import { libelleJour, mondayOf, type InstantIci } from "@/lib/dates";
import { etatCompteur, type EtatCompteur } from "@/lib/presences/compteur";
import {
  activitesDeLaSemaine,
  bilanSemaine,
  commencee,
  estRepos,
  programmeDeLaSemaine,
  verifierBascule,
  type BilanSemaine,
  type Presence,
} from "@/lib/presences/core";
import { suiviDesSemaines, type StatutSemaine } from "@/lib/presences/suivi";
import type { DaySchedule, Occurrence } from "@/lib/schedule/core";
import { heureCourte } from "@/lib/schedule/layout";
import type { Validation } from "@/lib/types";

/**
 * Règles de l'espace membre — module PUR, testé par `npm run test:espace`.
 *
 * Les présences suivent les règles communes au site, au bot et à l'admin
 * (`lib/presences/core.ts`) : ce module ne fait qu'en tirer ce que l'écran du
 * membre doit dire. Une règle recopiée ici finirait par diverger de celle du bot.
 */

/* ─── Présences ─────────────────────────────────────────────────────────── */

/** Ce que le membre VEUT : la valeur envoyée par le bouton, jamais l'inverse de l'état lu. */
export type Intention = "venir" | "retirer";

export function lireIntention(v: unknown): Intention | null {
  return v === "venir" || v === "retirer" ? v : null;
}

/**
 * L'adresse de « Mes présences » pour la semaine de ce lundi, avec d'éventuels
 * paramètres (`ok`, `erreur`, `activite`). La semaine courante n'en porte pas :
 * c'est l'adresse de l'onglet, celle que le menu marque comme active.
 */
export function adressePresences(lundi: string, aujourdHui: string, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams();
  if (lundi !== mondayOf(aujourdHui)) p.set("semaine", lundi);
  for (const [cle, valeur] of Object.entries(extra)) p.set(cle, valeur);
  const q = p.toString();
  return q ? `/espace?${q}` : "/espace";
}

export type Bascule =
  | { ok: true; activite: Occurrence }
  /** La clé ne désigne aucune activité au programme de cette semaine. */
  | { ok: false; code: "introuvable" }
  | { ok: false; code: "commencee"; activite: Occurrence };

/**
 * La bascule demandée, jugée par `verifierBascule` (la règle commune), traduite en
 * CODE d'URL : la page rédige le message (`messageDe`), et une adresse ne transporte
 * jamais de texte libre. Seule une activité TROUVÉE au programme est rendue : la
 * clé reçue, elle, peut être n'importe quoi.
 */
export function basculePermise(activites: readonly Occurrence[], cle: unknown, maintenant: InstantIci): Bascule {
  const v = verifierBascule(activites, cle, maintenant);
  if (v.ok) return { ok: true, activite: v.valeur };
  const trouvee = activites.find((a) => a.key === cle);
  return trouvee ? { ok: false, code: "commencee", activite: trouvee } : { ok: false, code: "introuvable" };
}

/**
 * Ce que `changerPresence` répond à une bascule REFUSÉE, et s'il redessine la page.
 *
 * Le message vit dans le bouton qui l'a envoyé (`BoutonPresence`) : il ne survit à
 * un redessin que si ce bouton reste dans la page. Une activité COMMENCÉE y reste
 * (verrouillée, dans le même composant) : on redessine. Une activité disparue —
 * annulée, supprimée, passée en « Repos » — n'y aurait plus de bouton, et le refus
 * partait avec lui (constaté en revue) : on ne redessine PAS, le bouton se retire
 * (`perimee`), et le message dit de recharger au lieu de prétendre la liste à jour.
 */
export function refusDeBascule(code: "introuvable" | "commencee"): {
  message: string;
  redessiner: boolean;
  perimee: boolean;
} {
  if (code === "commencee") {
    return {
      message: "Trop tard : l'activité a commencé, et ta présence ne se change plus.",
      redessiner: true,
      perimee: false,
    };
  }
  return {
    message:
      "Cette activité n'est plus au programme de la semaine (annulée, retirée ou passée en jour de repos) : rien n'a été enregistré. Recharge la page pour voir la semaine à jour.",
    redessiner: false,
    perimee: true,
  };
}

/** « Dressage, mardi 3 novembre à 20h » — pour nommer l'activité dans un message. */
export function libelleActivite(o: Pick<Occurrence, "title" | "date" | "startTime">): string {
  const titre = o.title.trim() || "Activité";
  return `${titre}, ${libelleJour(o.date)} à ${heureCourte(o.startTime)}`;
}

/** Une ligne de « Mes présences » : ce que la personne voit d'une occurrence, ou d'une présence. */
export type LigneActivite =
  /** Au programme (`activitesDeLaSemaine`) : le bouton tant qu'elle n'a pas commencé, verrouillée ensuite. */
  | { genre: "activite"; o: Occurrence; annoncee: boolean; commencee: boolean }
  /** Annulée : sans bouton. Une présence annoncée ne compte plus, mais n'est pas effacée. */
  | { genre: "annulee"; o: Occurrence; annoncee: boolean }
  /**
   * Un « Repos » où la personne s'était annoncée (le créneau est passé en « Repos »
   * depuis). Un Repos sans annonce ne s'affiche pas : il n'y a rien à y choisir.
   * `compte` : la présence compte encore (jour passé, `PasseFige`).
   */
  | { genre: "repos"; o: Occurrence; compte: boolean }
  /** Présence d'un jour passé dont l'activité a quitté le programme depuis : elle compte encore (`PasseFige`). */
  | { genre: "retiree"; cle: string; date: string };

export interface SemaineDuMembre {
  /** Les jours qui ont quelque chose à montrer, dans l'ordre. */
  jours: { date: string; lignes: LigneActivite[] }[];
  /** Le nombre d'activités où l'on peut s'annoncer : l'état vide se décide sur lui, pas sur les occurrences. */
  activites: number;
  /** Présences sur des activités sorties du programme qui ne comptent PAS (jour pas encore passé). */
  horsProgramme: number;
  /**
   * Parmi elles, celles d'AUJOURD'HUI : l'activité a peut-être déjà eu lieu, et le passé
   * ne se fige qu'au jour suivant (voir `phraseRepos`). Elles ne se disent pas « ne
   * compte pas » : demain, la même ligne dirait « compte toujours ».
   */
  horsProgrammeAujourdHui: number;
}

/**
 * Ce que « Mes présences » montre de la semaine, ligne par ligne — de quoi faire dire
 * à la liste la même chose qu'au compteur.
 *
 * Seules les activités de `activitesDeLaSemaine` reçoivent un bouton : un « Repos »
 * en recevait un, que l'action refusait à chaque clic (« n'est plus au programme »),
 * sans fin. `bilan` est celui du compteur, compté avec le passé figé : une présence
 * faite un jour passé sur une activité disparue depuis y compte, la liste la montre
 * donc aussi — sinon le compteur disait 2 au-dessus d'une seule « ✓ Tu étais là ».
 */
export function semaineDuMembre(
  jours: readonly DaySchedule[],
  presences: readonly Pick<Presence, "occurrenceKey" | "date">[],
  bilan: Pick<BilanSemaine, "cles">,
  maintenant: InstantIci,
): SemaineDuMembre {
  const activites = new Set(activitesDeLaSemaine(jours).map((o) => o.key));
  const annoncees = new Set(presences.map((p) => p.occurrenceKey));
  const lignes = new Map<string, LigneActivite[]>(jours.map((j) => [j.date, []]));

  for (const j of jours) {
    for (const o of j.occurrences) {
      const annoncee = annoncees.has(o.key);
      if (activites.has(o.key)) {
        lignes.get(j.date)!.push({ genre: "activite", o, annoncee, commencee: commencee(o, maintenant) });
      } else if (o.cancelled && (!estRepos(o) || annoncee)) {
        // Un « Repos » annulé n'est pas une séance annulée : sans annonce, il n'y a rien
        // à dire (« Annulée » en `text-danger` au-dessus d'un jour de repos, constaté en revue).
        lignes.get(j.date)!.push({ genre: "annulee", o, annoncee });
      } else if (estRepos(o) && annoncee) {
        lignes.get(j.date)!.push({ genre: "repos", o, compte: bilan.cles.has(o.key) });
      }
    }
  }

  const affichees = new Set(jours.flatMap((j) => j.occurrences.map((o) => o.key)));
  let horsProgramme = 0;
  let horsProgrammeAujourdHui = 0;
  for (const p of presences) {
    if (affichees.has(p.occurrenceKey)) continue;
    const jour = bilan.cles.has(p.occurrenceKey) ? lignes.get(p.date) : undefined;
    if (jour) jour.push({ genre: "retiree", cle: p.occurrenceKey, date: p.date });
    else {
      horsProgramme++;
      if (p.date === maintenant.date) horsProgrammeAujourdHui++;
    }
  }

  return {
    jours: [...lignes].filter(([, l]) => l.length > 0).map(([date, l]) => ({ date, lignes: l })),
    activites: activites.size,
    horsProgramme,
    horsProgrammeAujourdHui,
  };
}

/**
 * Ce que la ligne d'un « Repos » où la personne s'était annoncée lui dit de sa présence.
 *
 * Le passé se fige au JOUR (`date < aujourdHui`), pas à l'heure, et une présence ne
 * garde pas l'heure de l'activité : un mercredi à 13 h, la séance de 10 h passée en
 * « Repos » depuis dit « ne compte plus », et le jeudi la même ligne dit « compte
 * toujours ». La règle commune ne change pas ; ce texte, lui, ne promet rien pour le
 * jour même. Une présence qui compte est forcément d'un jour passé.
 */
export function phraseRepos(compte: boolean, date: string, aujourdHui: string): string {
  if (compte) return "Devenue un jour de repos depuis. Tu y étais : ta présence compte toujours.";
  if (date === aujourdHui) {
    return "Devenue un jour de repos : ce n'est plus une activité. Tu avais dit venir : ta présence sera comptée ou non à partir de demain, selon le programme.";
  }
  return "Devenue un jour de repos : ce n'est plus une activité. Tu avais dit venir, cette présence ne compte plus.";
}

/**
 * La phrase sous la liste pour les présences portant sur une activité SORTIE du
 * programme sans compter (jour pas encore passé) ; `null` s'il n'y en a pas. Celles
 * d'aujourd'hui sont dites à part, pour la même raison que `phraseRepos`.
 */
export function phraseHorsProgramme(horsProgramme: number, aujourdHui: number): string | null {
  const ailleurs = horsProgramme - aujourdHui;
  const phrases: string[] = [];
  if (ailleurs > 0) {
    phrases.push(
      ailleurs === 1
        ? "1 présence annoncée cette semaine porte sur une activité qui n'est plus au programme : elle ne compte pas."
        : `${ailleurs} présences annoncées cette semaine portent sur des activités qui ne sont plus au programme : elles ne comptent pas.`,
    );
  }
  if (aujourdHui > 0) {
    phrases.push(
      aujourdHui === 1
        ? "1 présence annoncée pour aujourd'hui porte sur une activité qui n'est plus au programme : elle sera comptée ou non à partir de demain, selon le programme."
        : `${aujourdHui} présences annoncées pour aujourd'hui portent sur des activités qui ne sont plus au programme : elles seront comptées ou non à partir de demain, selon le programme.`,
    );
  }
  return phrases.length > 0 ? phrases.join(" ") : null;
}

/**
 * « Mes présences » d'une semaine, telle que la juge l'administration : le statut de
 * la semaine (`suiviDesSemaines`, le juge de l'admin et du bot), le compteur compté
 * avec le passé figé, et les lignes de la liste (`semaineDuMembre`), toutes tirées
 * du MÊME bilan. Le compteur jugeait seul toute semaine passée : une semaine
 * excusée (« abs » chez l'admin) s'y lisait « Semaine terminée : il en a manqué 2 ».
 *
 * `contexte` : l'arrivée et les semaines excusées de la fiche (`contexteDuCompte`).
 *
 * `presencesDeTous` : les présences de TOUT LE MONDE sur la semaine (`presencesEntre`).
 * Elles disent quelles activités ont eu lieu avant de quitter le programme : sans
 * elles, une semaine de 2 activités dont l'une est mise au repos APRÈS COUP passerait
 * de « jugée » à « non exigée » pour une membre qui n'y est pas venue, alors que l'admin
 * (qui les passe) la voit toujours manquée. Le verdict d'une semaine ne dépend pas de
 * qui la regarde : le champ est obligatoire, un oubli ne se rattrape pas en silence.
 */
export function vueDeLaSemaine(p: {
  lundi: string;
  jours: readonly DaySchedule[];
  presences: readonly Pick<Presence, "occurrenceKey" | "date">[];
  presencesDeTous: readonly Pick<Presence, "occurrenceKey" | "date">[];
  contexte: { arriveeLe: string | null; excusees: ReadonlySet<string> };
  maintenant: InstantIci;
}): { statut: StatutSemaine; compteur: EtatCompteur; semaine: SemaineDuMembre } {
  const programme = programmeDeLaSemaine(p.jours);
  const bilan = bilanSemaine(programme.activites, p.presences, {
    lundi: p.lundi,
    aujourdHui: p.maintenant.date,
    annulees: programme.annulees,
  });
  const { statut } = suiviDesSemaines({
    lundis: [p.lundi],
    aujourdHui: p.maintenant.date,
    arriveeLe: p.contexte.arriveeLe,
    excusees: p.contexte.excusees,
    programmes: new Map([[p.lundi, programme]]),
    presences: p.presences,
    presencesDeTous: p.presencesDeTous,
  }).cases[0];
  return {
    statut,
    compteur: etatCompteur(programme.activites, bilan, p.lundi, p.maintenant, statut),
    semaine: semaineDuMembre(p.jours, p.presences, bilan, p.maintenant),
  };
}

/* ─── Description publique ──────────────────────────────────────────────── */

/** La plus longue description en base fait un peu plus de 500 caractères. */
export const DESCRIPTION_MAX = 800;

/**
 * Un texte saisi, remis d'aplomb : fins de ligne unifiées (y compris les fins de
 * ligne Unicode U+0085, U+2028, U+2029), tabulations changées en espaces, autres
 * caractères de contrôle retirés (C0, DEL et C1), espaces de fin de ligne ôtées,
 * pas plus d'une ligne vide d'affilée.
 */
export function normaliserTexte(brut: unknown): string {
  return String(brut ?? "")
    .replace(/\r\n?|[\u0085\u2028\u2029]/g, "\n")
    // Une tabulation (ou \v, \f) sépare deux mots : une espace, pas rien.
    .replace(/[\p{Cc}]/gu, (c) => (c === "\n" ? c : c === "\t" || c === "\v" || c === "\f" ? " " : ""))
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * La description proposée. VIDE est permis : c'est demander le retrait de sa
 * description, ce qui passe aussi par l'administration.
 */
export function validerDescription(brut: unknown, publiee: string | null): Validation<string> {
  const texte = normaliserTexte(brut);
  if (texte.length > DESCRIPTION_MAX) {
    return {
      ok: false,
      erreur: `Ta description fait ${texte.length} caractères : ${DESCRIPTION_MAX} au plus.`,
    };
  }
  if (texte === normaliserTexte(publiee)) {
    return {
      ok: false,
      erreur: texte ? "C'est déjà ta description publiée." : "Tu n'as pas de description publiée à retirer.",
    };
  }
  return { ok: true, valeur: texte };
}

/** Le motif d'un refus, écrit par l'administration et lu par le membre. */
export const MOTIF_REFUS_MAX = 500;
