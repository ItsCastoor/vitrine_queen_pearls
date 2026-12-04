"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/permissions";
import { aujourdHuiIci, lundiDemande, mondayOf } from "@/lib/dates";
import { semaineDemandee } from "@/lib/presences/core";
import {
  donnerChance,
  excuser,
  retirerChance,
  retirerExcuse,
  type IssueEcriture,
} from "@/lib/presences/suivi-queries";

/**
 * Les gestes de l'administration sur le suivi des présences : excuser une semaine
 * (« abs »), donner une deuxième chance — et les retirer.
 *
 * Gardées par le module « absences » (clé inchangée, libellé « Présences ») et
 * revérifiées dans CHAQUE action : une Server Action se joint par un POST direct,
 * sans passer par la page. Tout ce qui vient du formulaire (fiche, semaine, motif)
 * est relu ici ; la fiche doit exister et être active (`suivi-queries.ts`, sous
 * verrou).
 *
 * Quatre actions et non une bascule : chaque bouton envoie le geste VOULU. Deux
 * clics donnent deux fois la même chose, jamais « excuser » puis « retirer ».
 *
 * Un refus n'est jamais silencieux : il repart dans l'URL en CODE (`&erreur=…`),
 * que la page traduit par `messageDe`. Un succès repart sur une URL propre.
 */

const PAGE = "/admin/presences";

function idDe(brut: FormDataEntryValue | null): number | null {
  const n = Number(brut);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Une semaine reçue, ramenée à son lundi (`lundiDemande`), et seulement si elle est
 * dans les bornes où l'on s'annonce — celles de `semaineDemandee`, qui rend la
 * semaine courante pour tout le reste, d'où la comparaison.
 */
function semaineRecue(brut: FormDataEntryValue | null, aujourdHui: string): string | null {
  const lundi = lundiDemande(brut);
  return lundi && semaineDemandee(lundi, aujourdHui) === lundi ? lundi : null;
}

/** Le motif d'une excuse : une ligne, 191 caractères au plus (la colonne). */
function motifDe(brut: FormDataEntryValue | null): string | null {
  if (typeof brut !== "string") return null;
  const ligne = brut
    .replace(/[\p{Cc}\u2028\u2029]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return ligne ? Array.from(ligne).slice(0, 191).join("") : null;
}

/** Retour à la vue « Semaine » d'où le geste est parti, avec le code du résultat. */
function retour(formData: FormData, aujourdHui: string, code: { ok: string } | { erreur: string }): never {
  const p = new URLSearchParams({ vue: "semaine", semaine: semaineDemandee(formData.get("semaine"), aujourdHui) });
  if ("ok" in code) p.set("ok", code.ok);
  else p.set("erreur", code.erreur);
  redirect(`${PAGE}?${p.toString()}`);
}

/** L'issue d'une écriture, en code d'URL. */
function codeDe(issue: IssueEcriture, fait: string, deja: string): { ok: string } | { erreur: string } {
  if (issue === "fiche") return { erreur: "fiche" };
  return { ok: issue === "ecrit" ? fait : deja };
}

/** Lit la fiche et la semaine visée, ou repart avec le refus. */
function lireCible(formData: FormData, aujourdHui: string): { fiche: number; lundi: string } {
  const fiche = idDe(formData.get("fiche"));
  if (!fiche) retour(formData, aujourdHui, { erreur: "fiche" });
  const lundi = semaineRecue(formData.get("lundi"), aujourdHui);
  if (!lundi) retour(formData, aujourdHui, { erreur: "semaine" });
  return { fiche, lundi };
}

/**
 * Exécute l'écriture, et dit si la base l'a refusée au lieu de laisser la page
 * d'erreur générique : le geste est à refaire, rien n'a été enregistré.
 */
async function ecrire<T>(nom: string, ecriture: () => Promise<T>): Promise<{ ok: true; valeur: T } | { ok: false }> {
  try {
    return { ok: true, valeur: await ecriture() };
  } catch (err) {
    console.error(`[presences] ${nom} impossible`, err);
    return { ok: false };
  }
}

export async function excuserSemaine(formData: FormData): Promise<void> {
  await requirePermission("absences");
  const aujourdHui = aujourdHuiIci();
  const { fiche, lundi } = lireCible(formData, aujourdHui);
  const r = await ecrire("excuse", () => excuser(fiche, lundi, motifDe(formData.get("motif"))));
  if (!r.ok) retour(formData, aujourdHui, { erreur: "base" });
  revalidatePath(PAGE);
  retour(formData, aujourdHui, codeDe(r.valeur, "excusee", "deja-excusee"));
}

export async function retirerExcuseSemaine(formData: FormData): Promise<void> {
  await requirePermission("absences");
  const aujourdHui = aujourdHuiIci();
  const { fiche, lundi } = lireCible(formData, aujourdHui);
  const r = await ecrire("retrait d'excuse", () => retirerExcuse(fiche, lundi));
  if (!r.ok) retour(formData, aujourdHui, { erreur: "base" });
  revalidatePath(PAGE);
  retour(formData, aujourdHui, r.valeur ? { ok: "excuse-retiree" } : { erreur: "plus-d-excuse" });
}

/**
 * Une deuxième chance se donne pour une semaine qui n'est pas terminée : pour une
 * semaine passée, l'issue serait jugée avant même d'être donnée.
 *
 * Qu'elle aille à un membre SOUS le minimum est le choix de l'administration — la
 * page ne propose le bouton qu'à ceux-là — et n'est pas revérifié ici : le refuser
 * demanderait de relire tout le programme pour un geste sans danger, qui se retire.
 */
export async function donnerDeuxiemeChance(formData: FormData): Promise<void> {
  await requirePermission("absences");
  const aujourdHui = aujourdHuiIci();
  const { fiche, lundi } = lireCible(formData, aujourdHui);
  if (lundi < mondayOf(aujourdHui)) retour(formData, aujourdHui, { erreur: "semaine-passee" });
  const r = await ecrire("deuxieme chance", () => donnerChance(fiche, lundi));
  if (!r.ok) retour(formData, aujourdHui, { erreur: "base" });
  revalidatePath(PAGE);
  retour(formData, aujourdHui, codeDe(r.valeur, "chance-donnee", "deja-chance"));
}

export async function retirerDeuxiemeChance(formData: FormData): Promise<void> {
  await requirePermission("absences");
  const aujourdHui = aujourdHuiIci();
  const { fiche, lundi } = lireCible(formData, aujourdHui);
  const r = await ecrire("retrait de deuxieme chance", () => retirerChance(fiche, lundi));
  if (!r.ok) retour(formData, aujourdHui, { erreur: "base" });
  revalidatePath(PAGE);
  retour(formData, aujourdHui, r.valeur ? { ok: "chance-retiree" } : { erreur: "plus-de-chance" });
}
