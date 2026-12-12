/**
 * Les rôles Discord de niveau (Débutant, Intermédiaire, Avancé) : le bot donne celui du niveau
 * d'une fiche et retire les deux autres, et retire les trois à un compte qui n'est plus celui de la
 * fiche.
 *
 * Module sans `server-only` (testable par `npm run test:niveaux`, `fetch` injecté) et qui
 * **NE LÈVE JAMAIS**, pour la même raison que `reactions.ts` : l'appelant a déjà enregistré la
 * fiche, et l'échec d'un rôle ne doit ni l'annuler ni emporter la page — il se RAPPORTE.
 *
 * Réglage : `DISCORD_ROLES_NIVEAUX`, au format `debutant=<id>,intermediaire=<id>,avance=<id>`.
 * Absente ou vide, la fonction est INACTIVE (`ignore`) : c'est le mode d'avant son installation,
 * aucun rôle n'est touché et rien n'est signalé. Mal formée (un seul morceau illisible suffit),
 * elle est signalée (`configuration`) et n'agit pas : mieux vaut ne rien faire qu'attribuer ou
 * oublier de retirer le mauvais rôle.
 *
 * Quatre règles de sûreté :
 * - le bot ne touche QU'À ces trois rôles ;
 * - il ajoute le nouveau AVANT de retirer les anciens : un échec à mi-chemin laisse la personne
 *   avec un rôle de trop, jamais sans aucun ;
 * - un niveau inconnu (`null`) ne retire rien : « pas encore classée » n'est pas « à déclasser » ;
 * - une requête qui échoue (réponse d'erreur OU exception : délai dépassé, réseau coupé) n'empêche
 *   jamais les retraits suivants.
 *
 * Permissions : « Gérer les rôles », et le rôle du bot PLACÉ AU-DESSUS des trois rôles de niveau
 * dans la liste des rôles du serveur — Discord refuse (403) de donner un rôle plus haut que le sien.
 */

import { estIdDiscord } from "./ids";
import { userAgent } from "./reactions";
import { IDS_NIVEAUX, normaliserNiveau, type NiveauId } from "../niveaux";
import { messageSansSecret } from "./secret";

const DISCORD_API = "https://discord.com/api/v10";
const DELAI_REQUETE_MS = 5000;
const ATTENTE_MAX_MS = 3000;

export type RolesNiveaux = Partial<Record<NiveauId, string>>;

export interface LectureRolesNiveaux {
  roles: RolesNiveaux;
  /** Ce qui est illisible dans le réglage : une ligne par problème, en français. */
  problemes: string[];
}

function cleDeNiveau(brut: string): NiveauId | null {
  // « Débutant », « AVANCÉ » : accents et casse tolérés, c'est un réglage saisi à la main.
  const k = brut
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
  return (IDS_NIVEAUX as readonly string[]).includes(k) ? (k as NiveauId) : null;
}

export function lireRolesNiveaux(brut: string | null | undefined): LectureRolesNiveaux {
  const roles: RolesNiveaux = {};
  const problemes: string[] = [];
  if (!brut || !brut.trim()) return { roles, problemes };

  const vus = new Map<string, NiveauId>();
  for (const morceau of brut.split(",")) {
    const m = morceau.trim();
    if (!m) continue;
    const egal = m.indexOf("=");
    if (egal < 0) {
      problemes.push(`« ${m} » : il manque « = » (format niveau=identifiant).`);
      continue;
    }
    const niveau = cleDeNiveau(m.slice(0, egal));
    const id = m.slice(egal + 1).trim();
    if (!niveau) {
      problemes.push(`« ${m.slice(0, egal).trim()} » n'est pas un niveau (debutant, intermediaire ou avance).`);
      continue;
    }
    if (!estIdDiscord(id)) {
      problemes.push(`${niveau} : « ${id} » n'est pas un identifiant de rôle Discord (17 à 20 chiffres).`);
      continue;
    }
    if (roles[niveau]) {
      problemes.push(`${niveau} est déclaré deux fois : seul le premier est gardé.`);
      continue;
    }
    const autre = vus.get(id);
    if (autre) {
      // Un même rôle pour deux niveaux : donner l'un retirerait l'autre.
      problemes.push(`${niveau} et ${autre} portent le même rôle : ${niveau} est ignoré.`);
      continue;
    }
    roles[niveau] = id;
    vus.set(id, niveau);
  }
  return { roles, problemes };
}

export interface PlanDesRoles {
  ajouter: string | null;
  retirer: string[];
}

/**
 * Ce qu'il faut faire pour que la personne porte le rôle de SON niveau et aucun des deux autres.
 * `niveau` nul, ou rôle de ce niveau non réglé : rien du tout (voir « sûreté » plus haut).
 */
export function planDesRoles(niveau: NiveauId | null, roles: RolesNiveaux): PlanDesRoles {
  if (!niveau) return { ajouter: null, retirer: [] };
  const ajouter = roles[niveau] ?? null;
  if (!ajouter) return { ajouter: null, retirer: [] };
  const retirer = IDS_NIVEAUX.filter((n) => n !== niveau)
    .map((n) => roles[n])
    .filter((id): id is string => !!id && id !== ajouter);
  return { ajouter, retirer };
}

export type EtatRoles =
  /** Le rôle de niveau est posé, les autres retirés. */
  | "ok"
  /** Rien à faire : fonction non réglée, niveau inconnu, compte non relié. Pas un échec. */
  | "ignore"
  /** 403 : « Gérer les rôles » manque, ou le rôle du bot est sous les rôles de niveau. */
  | "permission"
  /** Le compte n'est pas (ou plus) sur le serveur. */
  | "absent"
  /** Jeton, serveur ou réglage des rôles incorrect ou incomplet (401, serveur ou rôle inconnu). */
  | "configuration"
  /** Discord n'a pas répondu comme prévu (panne, limite de débit, réseau). */
  | "echec";

export interface ResultatRoles {
  etat: EtatRoles;
  /** Pour le journal : ce qui s'est passé, une ligne par étape. Jamais de secret. */
  details: string[];
}

export interface DependancesRoles {
  fetch: typeof fetch;
  attendre: (ms: number) => Promise<void>;
}

const parDefaut: DependancesRoles = {
  fetch: (...args) => fetch(...args),
  attendre: (ms) => new Promise((fin) => setTimeout(fin, ms)),
};

const MOTIF = encodeURIComponent("Niveau mis à jour depuis le site du club");

/**
 * Le sens d'une réponse d'erreur. Discord distingue ses 404 par un code : 10007 membre inconnu et
 * 10013 utilisateur inconnu (la personne n'est pas sur le serveur), 10011 rôle inconnu et 10004
 * serveur inconnu (réglage faux). Un 401 est un jeton refusé : réessayer ne servirait à rien.
 */
export function classer(statut: number, code: number | undefined): EtatRoles {
  if (statut === 403) return "permission";
  if (statut === 401) return "configuration";
  if (statut === 404) {
    if (code === 10007 || code === 10013) return "absent";
    if (code === 10011 || code === 10004) return "configuration";
  }
  return "echec";
}

interface Cible {
  discordUserId: string | null | undefined;
  serveur: string | null | undefined;
  token: string | null | undefined;
  env?: Record<string, string | undefined>;
}

/**
 * Exécute un plan : le rôle à poser d'abord (un échec arrête tout), puis les rôles à retirer un par un
 * (un échec n'arrête pas les suivants ; on garde le premier). Ne lève jamais.
 */
async function executer(c: Cible, plan: PlanDesRoles, dep: DependancesRoles, details: string[]): Promise<EtatRoles> {
  const base = `${DISCORD_API}/guilds/${c.serveur}/members/${c.discordUserId}/roles`;

  /** Une requête, avec UNE nouvelle tentative si Discord demande d'attendre peu. */
  const appeler = async (methode: "PUT" | "DELETE", role: string): Promise<EtatRoles> => {
    try {
      const envoyer = () =>
        dep.fetch(`${base}/${role}`, {
          method: methode,
          headers: { Authorization: `Bot ${c.token}`, "User-Agent": userAgent(c.env), "X-Audit-Log-Reason": MOTIF },
          signal: AbortSignal.timeout(DELAI_REQUETE_MS),
        });
      let res = await envoyer();
      if (res.status === 429) {
        const corps = (await res.json().catch(() => null)) as { retry_after?: number } | null;
        const attente = Math.ceil(Number(corps?.retry_after ?? 1) * 1000);
        if (!Number.isFinite(attente) || attente > ATTENTE_MAX_MS) {
          details.push(`${methode} ${role} : 429, Discord demande d'attendre trop longtemps.`);
          return "echec";
        }
        await dep.attendre(attente);
        res = await envoyer();
      }
      if (res.ok) return "ok";
      const corps = (await res.json().catch(() => null)) as { code?: number; message?: string } | null;
      details.push(`${methode} ${role} : ${res.status}${corps?.message ? ` ${corps.message.slice(0, 120)}` : ""}`);
      return classer(res.status, corps?.code);
    } catch (err) {
      // Délai dépassé, réseau coupé : une requête perdue ne doit pas emporter les suivantes.
      details.push(`${methode} ${role} : ${messageSansSecret(err, c.token)}`);
      return "echec";
    }
  };

  if (plan.ajouter) {
    const pose = await appeler("PUT", plan.ajouter);
    if (pose !== "ok") return pose;
    details.push("rôle de niveau posé");
  }

  let pire: EtatRoles = "ok";
  for (const role of plan.retirer) {
    const etat = await appeler("DELETE", role);
    if (etat !== "ok" && pire === "ok") pire = etat;
  }
  return pire;
}

/** Les vérifications communes : `null` si tout est prêt, sinon le résultat à rendre tel quel. */
function preparer(c: Cible, roles: RolesNiveaux): ResultatRoles | null {
  if (Object.keys(roles).length === 0) return { etat: "ignore", details: ["Rôles de niveau non réglés : rien à faire."] };
  if (!estIdDiscord(c.discordUserId)) return { etat: "ignore", details: ["Fiche sans compte Discord relié."] };
  if (!c.token || !estIdDiscord(c.serveur)) {
    return { etat: "configuration", details: ["Bot Discord non configuré (DISCORD_BOT_TOKEN, DISCORD_GUILD_ID)."] };
  }
  return null;
}

/**
 * Donne à `discordUserId` le rôle de `niveau` et retire les deux autres. Ne lève jamais.
 * Chaque appel est idempotent côté Discord (ajouter un rôle déjà porté, retirer un rôle absent :
 * 204 dans les deux cas) : rejouer une synchronisation est sans danger — c'est ce qui permet de
 * « réessayer » en enregistrant de nouveau la fiche.
 */
export async function synchroniserRoleDeNiveau(
  p: Cible & { niveau: NiveauId | null; roles: RolesNiveaux },
  dep: DependancesRoles = parDefaut,
): Promise<ResultatRoles> {
  const details: string[] = [];
  try {
    if (Object.keys(p.roles).length === 0) return { etat: "ignore", details: ["Rôles de niveau non réglés : rien à faire."] };
    if (!p.niveau) return { etat: "ignore", details: ["Niveau non attribué : aucun rôle touché."] };
    const refus = preparer(p, p.roles);
    if (refus) return refus;

    const plan = planDesRoles(p.niveau, p.roles);
    if (!plan.ajouter) {
      return { etat: "configuration", details: [`Aucun rôle réglé pour le niveau « ${p.niveau} » (DISCORD_ROLES_NIVEAUX).`] };
    }
    return { etat: await executer(p, plan, dep, details), details };
  } catch (err) {
    details.push(messageSansSecret(err, p.token));
    return { etat: "echec", details };
  }
}

/**
 * Retire les trois rôles de niveau à un compte — celui qui n'est plus relié à la fiche (lien
 * corrigé ou retiré) : sans cela, une fiche reliée par erreur au compte de quelqu'un d'autre lui
 * laisserait son rôle pour toujours. Ne lève jamais.
 */
export async function retirerRolesDeNiveau(
  p: Cible & { roles: RolesNiveaux },
  dep: DependancesRoles = parDefaut,
): Promise<ResultatRoles> {
  const details: string[] = [];
  try {
    const refus = preparer(p, p.roles);
    if (refus) return refus;
    const retirer = IDS_NIVEAUX.map((n) => p.roles[n]).filter((id): id is string => !!id);
    return { etat: await executer(p, { ajouter: null, retirer }, dep, details), details };
  } catch (err) {
    details.push(messageSansSecret(err, p.token));
    return { etat: "echec", details };
  }
}

/**
 * Le niveau dont le rôle doit être posé pour cette fiche, ou `null` quand il n'y a rien à poser :
 * une fiche inactive n'entre nulle part, sans compte relié il n'y a personne à qui donner le rôle,
 * sans niveau il n'y a pas de rôle à donner. Une même règle pour « enregistrer la fiche »,
 * « resynchroniser les rôles » et l'écran de liaison des comptes.
 */
export function niveauASynchroniser(f: {
  niveau: string | null | undefined;
  active: boolean;
  discordUserId: string | null | undefined;
}): NiveauId | null {
  if (!f.active || !estIdDiscord(f.discordUserId)) return null;
  return normaliserNiveau(f.niveau);
}

/** Le plus grave de plusieurs résultats, pour n'afficher qu'un seul avertissement. */
const GRAVITE: Record<EtatRoles, number> = { ok: 0, ignore: 0, absent: 1, echec: 2, permission: 3, configuration: 4 };

export function pireEtat(etats: readonly EtatRoles[]): EtatRoles {
  return etats.reduce<EtatRoles>((pire, e) => (GRAVITE[e] > GRAVITE[pire] ? e : pire), "ok");
}
