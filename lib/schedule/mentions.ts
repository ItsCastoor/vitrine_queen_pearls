/**
 * Qui un rappel de cours notifie dans Discord.
 *
 * Module PUR : ni base, ni Next, ni réseau, ni lecture de l'environnement — les
 * valeurs arrivent en paramètres. C'est ce qui rend testable la seule chose
 * risquée ici : une mention de trop réveille un serveur entier, une mention de
 * moins fait taire un rappel sans une erreur.
 *
 * TROIS niveaux, du plus général au plus précis :
 *  1. le réglage du SITE (`DISCORD_MENTION_RAPPEL`), qui vaut quand rien d'autre
 *     n'est dit — par défaut tout le serveur (`@everyone`, choix du club) ;
 *  2. le choix d'un CRÉNEAU récurrent (colonne `mentions`) ;
 *  3. le choix d'une EXCEPTION datée (« cette semaine seulement » ou activité
 *     ponctuelle), qui l'emporte sur le créneau pour ce jour-là.
 *
 * Un choix vide ne dit rien : il retombe sur le niveau du dessus. C'est le même
 * principe que les autres champs d'une exception (un champ vide reprend la valeur
 * du créneau).
 *
 * Les rôles qu'on peut cocher sont ceux de `DISCORD_ROLES_MENTIONNABLES`. La porte,
 * c'est l'ENVOI : `destinatairesDuCours` ne laisse passer que les rôles de cette
 * liste, donc un identifiant glissé dans une requête fabriquée n'ouvre aucune
 * mention, et un rôle retiré de la liste cesse d'être notifié partout, y compris
 * dans les cours déjà réglés.
 *
 * L'enregistrement, lui, GARDE les identifiants bien formés même hors liste, et le
 * formulaire les montre cochés (« rôle retiré de la liste »). L'effacer à
 * l'enregistrement était le piège : un rôle retiré de la liste disparaissait du
 * formulaire, et un enregistrement sans rapport (changer un titre) écrivait « rien
 * de coché » — c'est-à-dire « ne rien dire », donc le réglage du site, `@everyone`
 * par défaut. Un cours silencieux se mettait à réveiller tout le serveur.
 */

/** Qui est notifié : tout le serveur, ou un ou plusieurs rôles. `null` = personne. */
export type Destinataires = "tous" | { roles: string[] };

/** Un rôle qu'on peut cocher dans l'admin. Le nom n'est que pour l'écran. */
export interface RoleMentionnable {
  id: string;
  nom: string;
}

/** Ce qui s'enregistre dans la colonne `mentions` pour « tout le serveur ». */
export const TOUT_LE_MONDE = "everyone";

/** Libellé de la case « tout le serveur ». */
export const LIBELLE_TOUT_LE_MONDE = "Tout le monde (@everyone)";

/**
 * Discord accepte jusqu'à 100 rôles dans `allowed_mentions`, et la colonne tient
 * 500 caractères : 20 rôles de 20 chiffres plus leurs virgules en font 420. La liste
 * PROPOSÉE est plafonnée au même nombre (`lireRolesMentionnables`) : sinon on pourrait
 * cocher plus de cases qu'on ne sait en enregistrer, et les dernières seraient perdues
 * sans un mot.
 */
const MAX_ROLES = 20;

const IDENTIFIANT = /^\d{17,20}$/;

/** « @Everyone » → « everyone » : la casse et l'arobase ne changent pas le sens. */
function jeton(brut: string): string {
  return brut.trim().toLowerCase().replace(/^@/, "");
}

function jetons(valeur: string | null | undefined): string[] {
  return (valeur ?? "")
    .split(/[\s,;]+/)
    .map(jeton)
    .filter(Boolean);
}

/**
 * Lit le réglage du SITE (`DISCORD_MENTION_RAPPEL`) : absent ou « everyone » = tout
 * le serveur, « aucune » = personne, un ou plusieurs identifiants séparés par des
 * virgules = ces rôles.
 *
 * Une valeur illisible — ou qui mélange « aucune » à autre chose — ne notifie
 * PERSONNE : réveiller tout le serveur sur une faute de frappe serait pire que se
 * taire un soir. « everyone » avec des rôles vaut « everyone » : il les contient.
 */
export function lireDestinataires(valeur: string | null | undefined): Destinataires | null {
  // Vide, et SEULEMENT vide : une valeur faite de séparateurs (« , ») est une valeur
  // illisible, donc personne — pas tout le serveur.
  if ((valeur ?? "").trim() === "") return "tous";
  const liste = jetons(valeur);
  if (liste.length === 0) return null;

  const roles: string[] = [];
  let tous = false;
  for (const j of liste) {
    if (j === "everyone" || j === "tous") tous = true;
    else if (IDENTIFIANT.test(j)) roles.push(j);
    else return null; // « aucune », « personne », ou une faute de frappe : personne.
  }
  if (tous) return "tous";
  return { roles: [...new Set(roles)] };
}

/**
 * Lit `DISCORD_ROLES_MENTIONNABLES` : « Nom=identifiant » séparés par des virgules
 * (ou des points-virgules, ou des retours à la ligne). Une entrée illisible est
 * ignorée plutôt que de faire échouer la page : l'admin n'offre alors pas ce rôle.
 * Un nom ne contient donc ni virgule ni point-virgule. Au-delà de 20 rôles, les suivants
 * ne sont pas proposés (voir `MAX_ROLES`) : « Tout le monde » les contient tous de toute façon.
 */
export function lireRolesMentionnables(valeur: string | null | undefined): RoleMentionnable[] {
  const vus = new Set<string>();
  const roles: RoleMentionnable[] = [];
  for (const entree of (valeur ?? "").split(/[,;\n]+/)) {
    const egal = entree.lastIndexOf("=");
    if (egal < 0) continue;
    const nom = entree.slice(0, egal).trim().slice(0, 60);
    const id = entree.slice(egal + 1).trim();
    if (!nom || !IDENTIFIANT.test(id) || vus.has(id)) continue;
    if (roles.length >= MAX_ROLES) break;
    vus.add(id);
    roles.push({ id, nom });
  }
  return roles;
}

/**
 * Ce que le formulaire envoie → ce qui s'enregistre.
 *
 * « Tout le serveur » contient tous les rôles : s'il est coché, il est seul. Les
 * rôles de la liste sont gardés dans l'ordre de la liste (pas celui du navigateur),
 * suivis des identifiants bien formés qui n'y sont PLUS (rôle retiré) : le
 * formulaire les montre cochés, et les effacer ici ferait retomber un cours
 * silencieux sur le réglage du site. Ils ne notifient personne pour autant — c'est
 * `destinatairesDuCours` qui garde la porte. Tout ce qui n'est pas un identifiant
 * est écarté. Rien de valable : `null`, c'est-à-dire « ne rien dire ».
 */
export function enregistrerMentions(
  choix: readonly string[],
  roles: readonly RoleMentionnable[],
): string | null {
  const coches = new Set(choix.map(jeton));
  if (coches.has(TOUT_LE_MONDE)) return TOUT_LE_MONDE;
  const connus = new Set(roles.map((r) => r.id));
  const dansLaListe = roles.map((r) => r.id).filter((id) => coches.has(id));
  const retires = [...coches].filter((j) => IDENTIFIANT.test(j) && !connus.has(j));
  const retenus = [...dansLaListe, ...retires].slice(0, MAX_ROLES);
  return retenus.length > 0 ? retenus.join(",") : null;
}

/** Les identifiants enregistrés qui ne sont plus dans la liste des rôles proposés. */
export function rolesRetires(
  valeur: string | null | undefined,
  roles: readonly RoleMentionnable[],
): string[] {
  const connus = new Set(roles.map((r) => r.id));
  return [...new Set(jetons(valeur))].filter((j) => IDENTIFIANT.test(j) && !connus.has(j));
}

/** Le libellé d'une case pour un rôle retiré de la liste : on sait lequel, sans afficher l'identifiant entier. */
export function libelleRoleRetire(id: string): string {
  return `Rôle retiré de la liste (…${id.slice(-4)}) : ne prévient plus personne`;
}

/** Deux choix disent-ils la même chose ? Sans tenir compte de l'ordre ni des doublons. */
export function memesMentions(a: string | null | undefined, b: string | null | undefined): boolean {
  const canon = (v: string | null | undefined) => [...new Set(jetons(v))].sort().join(",");
  return canon(a) === canon(b);
}

/** Ce qui est enregistré → les cases à cocher : les jetons, tels quels. */
export function mentionsCochees(valeur: string | null | undefined): string[] {
  return jetons(valeur);
}

/**
 * Qui un COURS notifie : son choix s'il en a un, le réglage du site sinon.
 *
 * Un choix enregistré mais qui ne désigne plus aucun rôle de la liste (rôle retiré
 * de `DISCORD_ROLES_MENTIONNABLES`) donne `null`, personne — et surtout pas le
 * réglage du site, qui réveillerait tout le serveur. Se taire ne coûte rien, et le
 * rapport du passage dit qui est mentionné.
 */
export function destinatairesDuCours(
  mentions: string | null | undefined,
  parDefaut: Destinataires | null,
  roles: readonly RoleMentionnable[],
): Destinataires | null {
  const choisis = jetons(mentions);
  if (choisis.length === 0) return parDefaut;
  if (choisis.includes(TOUT_LE_MONDE)) return "tous";
  const valables = roles.map((r) => r.id).filter((id) => choisis.includes(id));
  return valables.length > 0 ? { roles: valables } : null;
}

/** La mention, seule dans `content` : dans l'encadré, elle ne notifierait personne. */
export function texteDeMention(d: Destinataires | null | undefined): string | undefined {
  if (!d) return undefined;
  if (d === "tous") return "@everyone";
  return d.roles.length > 0 ? d.roles.map((r) => `<@&${r}>`).join(" ") : undefined;
}

/**
 * Ce que Discord a le droit de notifier : EXACTEMENT la mention voulue, rien d'autre.
 *
 * `parse: ["everyone"]` n'ouvre que `@everyone` et `@here` du `content` — qui ne
 * porte que notre mention : la description d'une séance vit dans l'encadré, où
 * aucune mention ne notifie jamais. Sans destinataire, `parse: []` : un
 * « @everyone » glissé n'importe où ne réveille personne.
 */
export function mentionsAutorisees(
  d: Destinataires | null | undefined,
): { parse: "everyone"[]; roles?: string[] } {
  if (!d) return { parse: [] };
  if (d === "tous") return { parse: ["everyone"] };
  return d.roles.length > 0 ? { parse: [], roles: [...d.roles] } : { parse: [] };
}

/**
 * Discord a-t-il VRAIMENT notifié ? Sans la permission « Mentionner @everyone »
 * (ou avec un rôle non mentionnable), le message part quand même, la mention
 * s'affiche en clair — et personne n'est prévenu, sans erreur. Le message créé le
 * dit : `mention_everyone`, `mention_roles`. Une réponse illisible ne prouve rien :
 * dans le doute, on ne crie pas au loup.
 *
 * Avec plusieurs rôles, il suffit qu'UN manque dans la réponse pour le signaler :
 * un rôle sans notification est un groupe de membres qui n'a pas été prévenu.
 */
export function mentionRetenue(
  d: Destinataires | null | undefined,
  cree: { mention_everyone?: unknown; mention_roles?: unknown } | null,
): boolean {
  if (!d || !cree) return true;
  if (d === "tous") return typeof cree.mention_everyone !== "boolean" || cree.mention_everyone;
  const rendus = cree.mention_roles;
  return !Array.isArray(rendus) || d.roles.every((r) => rendus.includes(r));
}

/** « tout le serveur », « personne », ou les noms des rôles : pour l'écran de l'admin. */
export function libelleDestinataires(
  d: Destinataires | null | undefined,
  roles: readonly RoleMentionnable[],
): string {
  if (!d) return "personne";
  if (d === "tous") return "tout le serveur (@everyone)";
  return (
    d.roles.map((id) => roles.find((r) => r.id === id)?.nom ?? `un rôle hors liste (…${id.slice(-4)})`).join(", ") ||
    "personne"
  );
}
