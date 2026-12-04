/**
 * Rapprochement des fiches « Équipe & membres » et des comptes Discord.
 *
 * Module PUR : il ne fait que PROPOSER. Le lien lui-même est l'identifiant
 * Discord enregistré sur la fiche, confirmé par une administratrice ; jamais un
 * nom comparé à la volée. Les noms mentent trop sur ce serveur pour décider
 * seuls :
 * - un surnom de serveur est « Nom Star Stable | surnom », ou « Nom/surnom » ;
 * - il change d'une annonce à l'autre (« Holly Mcclaw », puis
 *   « Mamie Colette 🫧 ») ;
 * - l'orthographe diffère de la fiche (« Holly Macclaw » / « Holly Mcclaw ») ;
 * - certains l'écrivent en lettres décoratives Unicode (« ℳ𝒾𝓈𝓀𝒾𝓃 𝒢𝓇𝒶𝓎𝓌𝑒𝑒𝓀 »),
 *   que NFKC ramène aux lettres ordinaires.
 *
 * Venu de `lib/absences/rapprochement.ts` (octobre 2026) : le lien fiche ↔ compte
 * sert désormais aux présences et à l'espace membre, plus aux absences.
 */

import { estIdDiscord } from "@/lib/discord/ids";

export interface CompteDiscord {
  id: string;
  /** Le nom sous lequel on la connaît : surnom de serveur, sinon nom d'affichage. */
  pseudo: string;
  /** Tous les noms connus : surnom, nom d'affichage, identifiant, anciens pseudos. */
  noms: string[];
}

export interface FicheARapprocher {
  id: number;
  nom: string;
  discordUserId: string | null;
}

export type Confiance = "identique" | "proche";

export interface Suggestion {
  compteId: string;
  confiance: Confiance;
}

export type ResultatLiens =
  | { ok: true; changements: { ficheId: number; discordUserId: string | null }[] }
  | { ok: false; motif: "illisible" | "doublon" | "perime"; ficheIds: number[] };

/**
 * Lit le formulaire de liaison : `discord-<id>` (la liste), `avant-<id>` (la
 * valeur en base à l'affichage), `accepter-<id>` (une suggestion cochée).
 *
 * Une suggestion cochée vaut choix, sauf si un compte a été choisi dans la liste
 * de la même fiche : le choix explicite l'emporte.
 */
export function lireFormulaireLiens(entrees: Iterable<[string, unknown]>): {
  soumis: Map<number, string>;
  avant: Map<number, string>;
} {
  const soumis = new Map<number, string>();
  const avant = new Map<number, string>();
  const acceptees = new Map<number, string>();
  for (const [cle, valeur] of entrees) {
    if (typeof valeur !== "string") continue;
    const m = /^(discord|avant|accepter)-(\d+)$/.exec(cle);
    if (!m) continue;
    (m[1] === "discord" ? soumis : m[1] === "avant" ? avant : acceptees).set(Number(m[2]), valeur);
  }
  for (const [id, compte] of acceptees) {
    if (!soumis.get(id)) soumis.set(id, compte);
  }
  return { soumis, avant };
}

/**
 * Les liens à écrire, d'après le formulaire.
 *
 * `soumis` ne contient que les fiches présentes dans le formulaire : une fiche
 * créée après l'ouverture de la page garde son lien. Refuse un identifiant qui
 * n'en est pas un, et un compte donné à deux fiches — en comptant les liens déjà
 * en base des fiches absentes du formulaire.
 *
 * `avant` est la valeur en base AU MOMENT DE L'AFFICHAGE, renvoyée par le
 * formulaire. Si elle a changé depuis — autre onglet, autre administratrice —
 * tout est refusé : la valeur envoyée gagnait sinon toujours, et écrasait en
 * silence un lien corrigé entre-temps.
 */
export function liensAEcrire(
  fiches: readonly { id: number; discordUserId: string | null }[],
  soumis: ReadonlyMap<number, string>,
  avant: ReadonlyMap<number, string>,
): ResultatLiens {
  const final = new Map<number, string | null>();
  for (const f of fiches) {
    const brut = soumis.get(f.id);
    if (brut === undefined) {
      final.set(f.id, f.discordUserId);
      continue;
    }
    if (avant.get(f.id) !== (f.discordUserId ?? "")) return { ok: false, motif: "perime", ficheIds: [f.id] };
    const valeur = brut.trim();
    if (valeur !== "" && !estIdDiscord(valeur)) {
      return { ok: false, motif: "illisible", ficheIds: [f.id] };
    }
    final.set(f.id, valeur === "" ? null : valeur);
  }

  const parCompte = new Map<string, number>();
  for (const f of fiches) {
    const compte = final.get(f.id);
    if (!compte) continue;
    const autre = parCompte.get(compte);
    if (autre !== undefined) return { ok: false, motif: "doublon", ficheIds: [autre, f.id] };
    parCompte.set(compte, f.id);
  }

  return {
    ok: true,
    changements: fiches
      .filter((f) => final.get(f.id) !== f.discordUserId)
      .map((f) => ({ ficheId: f.id, discordUserId: final.get(f.id) ?? null })),
  };
}

/** « ℳ𝒾𝓈𝓀𝒾𝓃 𝒢𝓇𝒶𝓎𝓌𝑒𝑒𝓀 » → « miskin grayweek », « Élo » → « elo ». */
export function normaliser(texte: string): string {
  return texte
    .normalize("NFKC")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * La partie « nom Star Stable » d'un pseudo : ce qui précède `|` ou `/`.
 * « Lucy Silentrain | Pipoune » → « Lucy Silentrain ».
 */
export function partieNom(pseudo: string): string {
  return pseudo.normalize("NFKC").split(/[|/]/)[0] ?? "";
}

export function distance(a: string, b: string): number {
  if (a === b) return 0;
  const prec = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prec[0];
    prec[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const haut = prec[j];
      prec[j] = Math.min(prec[j] + 1, prec[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = haut;
    }
  }
  return prec[b.length];
}

/** Longueur minimale d'un mot pour compter seul : « emma » ou « eva » désignent trop de monde. */
const MOT_DISTINCTIF = 5;

/**
 * Ressemblance d'une fiche et d'un nom, de 0 à 1 : la part des mots de la fiche
 * retrouvés dans le nom. Un mot à une lettre près compte pour 0,9, s'il est
 * assez long pour qu'une coquille ne le confonde pas avec un autre.
 */
export function ressemblance(nomFiche: string, nom: string): { score: number; distinctif: boolean } {
  const mots = normaliser(nomFiche).split(" ").filter(Boolean);
  const autres = normaliser(partieNom(nom)).split(" ").filter(Boolean);
  if (mots.length === 0 || autres.length === 0) return { score: 0, distinctif: false };

  let total = 0;
  let distinctif = false;
  for (const [i, mot] of mots.entries()) {
    let meilleur = 0;
    for (const autre of autres) {
      if (autre === mot) meilleur = 1;
      else if (mot.length >= MOT_DISTINCTIF && distance(mot, autre) <= 1) meilleur = Math.max(meilleur, 0.9);
    }
    total += meilleur;
    // Le prénom vient d'une liste fermée de Star Stable (Holly, Stella…) : seul,
    // il désigne trop de monde. C'est le nom de famille qui distingue.
    if (meilleur > 0 && i > 0 && mot.length >= MOT_DISTINCTIF) distinctif = true;
  }
  const score = total / Math.max(mots.length, autres.length);
  return { score, distinctif };
}

function meilleurScore(fiche: FicheARapprocher, compte: CompteDiscord): number {
  let meilleur = 0;
  for (const nom of compte.noms) {
    const { score, distinctif } = ressemblance(fiche.nom, nom);
    // Un seul mot court en commun (« Emma ») ne suffit pas à proposer quelqu'un.
    if (score === 1 || (score >= 0.5 && distinctif)) meilleur = Math.max(meilleur, score);
  }
  return meilleur;
}

/**
 * Une suggestion par fiche non liée, au plus — ou aucune.
 *
 * - Un compte déjà lié à une fiche n'est proposé à aucune autre.
 * - Un compte n'est proposé qu'une fois : la fiche qui lui ressemble le plus
 *   l'emporte.
 * - Deux comptes aussi ressemblants pour une même fiche : aucune proposition.
 *   Présélectionner l'un des deux au hasard serait pire que de laisser choisir.
 */
export function rapprocher(
  fiches: readonly FicheARapprocher[],
  comptes: readonly CompteDiscord[],
): Map<number, Suggestion> {
  const lies = new Set(fiches.map((f) => f.discordUserId).filter((id): id is string => !!id));
  const libres = comptes.filter((c) => !lies.has(c.id));

  const nonLiees = fiches.filter((f) => !f.discordUserId);
  const scoresDe = new Map(
    nonLiees.map((f) => [f.id, libres.map((c) => ({ compte: c.id, score: meilleurScore(f, c) }))]),
  );
  // Un compte qui porte EXACTEMENT le nom d'une fiche lui revient : il ne doit
  // pas rendre ambiguë une autre fiche qui lui ressemble à moitié. Sans cela, une
  // seconde « Grayweek » faisait disparaître la suggestion de la première.
  const identiqueA = new Map<string, number[]>();
  for (const f of nonLiees) {
    for (const s of scoresDe.get(f.id)!) {
      if (s.score === 1) identiqueA.set(s.compte, [...(identiqueA.get(s.compte) ?? []), f.id]);
    }
  }

  const paires: { fiche: number; compte: string; score: number }[] = [];
  const ambigues = new Set<number>();
  for (const fiche of nonLiees) {
    const scores = scoresDe
      .get(fiche.id)!
      .filter((s) => s.score > 0)
      .filter((s) => s.score === 1 || !identiqueA.get(s.compte)?.some((id) => id !== fiche.id))
      .sort((a, b) => b.score - a.score);
    if (scores.length === 0) continue;
    if (scores.length > 1 && scores[1].score === scores[0].score) {
      ambigues.add(fiche.id);
      continue;
    }
    paires.push({ fiche: fiche.id, compte: scores[0].compte, score: scores[0].score });
  }

  // Deux fiches aussi proches d'un même compte : aucune des deux ne le reçoit.
  // Le trancher par l'ordre de la liste proposerait la mauvaise une fois sur deux.
  const meilleurParCompte = new Map<string, number[]>();
  for (const p of paires) {
    const vus = meilleurParCompte.get(p.compte) ?? [];
    vus.push(p.score);
    meilleurParCompte.set(p.compte, vus);
  }
  const disputes = new Set(
    [...meilleurParCompte].filter(([, s]) => s.filter((x) => x === Math.max(...s)).length > 1).map(([c]) => c),
  );

  paires.sort((a, b) => b.score - a.score);
  const pris = new Set<string>();
  const suggestions = new Map<number, Suggestion>();
  for (const p of paires) {
    if (ambigues.has(p.fiche) || disputes.has(p.compte) || pris.has(p.compte)) continue;
    pris.add(p.compte);
    suggestions.set(p.fiche, { compteId: p.compte, confiance: p.score === 1 ? "identique" : "proche" });
  }
  return suggestions;
}
