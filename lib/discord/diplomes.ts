/**
 * L'envoi d'un diplôme dans le salon Discord, avec la mention de la membre.
 *
 * Module sans `server-only` (testable par `npm run test:examens`, `fetch` injecté) et qui **NE LÈVE
 * JAMAIS** : l'appelant décide d'après l'état rendu ce qu'il enregistre et ce qu'il dit.
 *
 * Choix qui ne se devinent pas :
 * - **Le diplôme est une PIÈCE JOINTE, pas un encadré.** Un encadré demande la permission « Intégrer
 *   des liens », que Discord retire en silence (voir `rappels`) ; la pièce jointe demande « Joindre des
 *   fichiers ». Le message créé est relu pour VÉRIFIER que la pièce jointe y est : un salon sans cette
 *   permission posterait le texte seul et répondrait 2xx.
 * - **La mention reste dans `content`**, et `allowed_mentions` n'autorise QUE ce compte
 *   (`parse: []`, `users: [id]`) : le texte est le nôtre, mais un nom de membre n'y entre jamais.
 * - Sans la permission de mentionner (ou si la personne a quitté le serveur), Discord poste quand même
 *   sans notifier : l'état `ok-sans-mention` le dit, le diplôme EST envoyé.
 * - Un salon ou un serveur inconnu (404), un jeton refusé (401) : `configuration`, pas un échec à
 *   retenter. 403 : `permission`. Le reste (5xx, 413, réseau, 429 long) : `echec`.
 */

import { estIdDiscord } from "./ids";
import { userAgent } from "./reactions";
import { dateEnToutesLettres } from "../examens/diplome-modele";
import { libelleDuNiveau, type NiveauId } from "../niveaux";
import { messageSansSecret } from "./secret";

const DISCORD_API = "https://discord.com/api/v10";
const DELAI_REQUETE_MS = 15000;
const ATTENTE_MAX_MS = 3000;

export type EtatDiplome =
  /** Posté, avec le fichier et la mention. */
  | "ok"
  /** Posté avec le fichier, mais Discord n'a pas mentionné la personne. */
  | "ok-sans-mention"
  /** Salon, jeton ou serveur absent, mal formé ou inconnu de Discord. */
  | "configuration"
  /** 403 : le bot ne peut pas voir, écrire ou joindre un fichier dans ce salon. */
  | "permission"
  /** Posté SANS le fichier (permission « Joindre des fichiers » manquante). */
  | "sans-fichier"
  /** Discord n'a pas répondu comme prévu. */
  | "echec";

export interface ResultatDiplome {
  etat: EtatDiplome;
  /** L'identifiant du message posté, quand il l'a été (même `sans-fichier`). Sert à le retrouver. */
  messageId: string | null;
  /** Pour le journal : jamais de secret. */
  details: string[];
}

export interface DependancesDiplome {
  fetch: typeof fetch;
  attendre: (ms: number) => Promise<void>;
}

const parDefaut: DependancesDiplome = {
  fetch: (...args) => fetch(...args),
  attendre: (ms) => new Promise((fin) => setTimeout(fin, ms)),
};

/**
 * Le message qui accompagne le diplôme. Court, sans texte saisi (le nom de la membre est DANS
 * l'image, et la mention la désigne) : rien d'imprévu ne peut y entrer.
 */
export function messageDuDiplome(p: { mentionId: string; niveau: NiveauId; dateExamen: string }): string {
  const date = dateEnToutesLettres(p.dateExamen);
  const fin = date ? ` pour l'examen du ${date}` : "";
  return `Félicitations <@${p.mentionId}> ! Voici ton diplôme de dressage, niveau « ${libelleDuNiveau(p.niveau)} »${fin}.`;
}

/** Le nom du fichier joint : ASCII seulement, jamais un nom de membre. */
export function nomDuFichier(niveau: NiveauId): string {
  return `diplome-${niveau}.png`;
}

function classer(statut: number, code: number | undefined): EtatDiplome {
  if (statut === 403) return "permission";
  if (statut === 401) return "configuration";
  // 10003 salon inconnu, 10004 serveur inconnu : un réglage faux, que réessayer ne corrigera pas.
  if (statut === 404 && (code === 10003 || code === 10004)) return "configuration";
  return "echec";
}

export interface EnvoiDiplome {
  salon: string | null | undefined;
  token: string | null | undefined;
  /** Le compte Discord de la fiche : mentionné. */
  mentionId: string | null | undefined;
  niveau: NiveauId;
  dateExamen: string;
  png: Uint8Array;
  env?: Record<string, string | undefined>;
}

export async function envoyerDiplome(p: EnvoiDiplome, dep: DependancesDiplome = parDefaut): Promise<ResultatDiplome> {
  const details: string[] = [];
  const rendre = (etat: EtatDiplome, messageId: string | null = null): ResultatDiplome => ({ etat, messageId, details });
  try {
    if (!estIdDiscord(p.salon) || !p.token) {
      details.push("Salon des diplômes ou jeton du bot non réglé (DISCORD_SALON_DIPLOMES, DISCORD_BOT_TOKEN).");
      return rendre("configuration");
    }
    if (!estIdDiscord(p.mentionId)) {
      details.push("Compte Discord de la fiche absent ou mal formé : rien à mentionner.");
      return rendre("configuration");
    }

    const mentionId = p.mentionId;
    const fichier = nomDuFichier(p.niveau);
    const envoyer = () => {
      // Le corps est reconstruit à chaque tentative : un FormData consommé ne se rejoue pas.
      const corps = new FormData();
      corps.append(
        "payload_json",
        JSON.stringify({
          content: messageDuDiplome({ mentionId, niveau: p.niveau, dateExamen: p.dateExamen }),
          allowed_mentions: { parse: [], users: [mentionId] },
          attachments: [{ id: 0, filename: fichier }],
        }),
      );
      corps.append("files[0]", new Blob([p.png as BlobPart], { type: "image/png" }), fichier);
      return dep.fetch(`${DISCORD_API}/channels/${p.salon}/messages`, {
        method: "POST",
        // Pas de Content-Type : fetch pose lui-même celui du multipart, avec sa frontière.
        headers: { Authorization: `Bot ${p.token}`, "User-Agent": userAgent(p.env) },
        body: corps,
        signal: AbortSignal.timeout(DELAI_REQUETE_MS),
      });
    };

    let res = await envoyer();
    if (res.status === 429) {
      const corps = (await res.json().catch(() => null)) as { retry_after?: number } | null;
      const attente = Math.ceil(Number(corps?.retry_after ?? 1) * 1000);
      if (!Number.isFinite(attente) || attente > ATTENTE_MAX_MS) {
        details.push("429 : Discord demande d'attendre trop longtemps.");
        return rendre("echec");
      }
      await dep.attendre(attente);
      res = await envoyer();
    }

    if (!res.ok) {
      const erreur = (await res.json().catch(() => null)) as { code?: number; message?: string } | null;
      details.push(`POST message : ${res.status}${erreur?.message ? ` ${erreur.message.slice(0, 120)}` : ""}`);
      return rendre(classer(res.status, erreur?.code));
    }

    const message = (await res.json().catch(() => null)) as {
      id?: string;
      attachments?: unknown[];
      mentions?: { id?: string }[];
    } | null;
    const messageId = typeof message?.id === "string" ? message.id : null;
    if (!message || !Array.isArray(message.attachments) || message.attachments.length === 0) {
      details.push("Le message est posté mais Discord n'a gardé aucune pièce jointe.");
      return rendre("sans-fichier", messageId);
    }
    if (!Array.isArray(message.mentions) || !message.mentions.some((m) => m.id === mentionId)) {
      details.push("Le message est posté mais Discord n'y a pas retenu la mention.");
      return rendre("ok-sans-mention", messageId);
    }
    return rendre("ok", messageId);
  } catch (err) {
    details.push(messageSansSecret(err, p.token));
    return rendre("echec");
  }
}
