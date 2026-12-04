import "server-only";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { deuxiemesChances, semainesExcusees, staff } from "@/lib/db/schema";
import { triOrdonne } from "@/lib/admin/ordre";
import { avecReprise } from "@/lib/membre/reprise";

/**
 * Lectures et écritures du tableau de suivi des présences (admin) : les fiches
 * avec leurs dates (arrivée, essai, départ), les semaines excusées et les
 * deuxièmes chances. Les règles vivent dans `suivi.ts` (pur) : ici on charge et on
 * enregistre, rien d'autre.
 *
 * Les lectures LÈVENT : l'écran juge qui est sous le minimum, et un repli vide
 * présenterait une semaine excusée comme manquée.
 *
 * Les écritures vérifient, DANS la transaction et sous verrou, que la fiche
 * existe et est active : l'identifiant vient d'un formulaire (un POST se fabrique à
 * la main), et une fiche désactivée entre l'affichage et l'envoi — partie du club —
 * ne reçoit plus d'excuse ni de deuxième chance. Ce verrou est pris sur la fiche,
 * comme la clé étrangère le ferait : le même ordre que la suppression d'une fiche
 * (fiche, puis ses lignes en cascade). `avecReprise` rejoue la victime d'un
 * interblocage.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface FicheSuivi {
  id: number;
  nom: string;
  active: boolean;
  discordUserId: string | null;
  arriveeLe: string | null;
  essaiJusquAu: string | null;
  depart: string | null;
  departLe: string | null;
}

/** Toutes les fiches, actives ou non, dans l'ordre du site (`triOrdonne`). */
export async function fichesDuSuivi(): Promise<FicheSuivi[]> {
  return db
    .select({
      id: staff.id,
      nom: staff.name,
      active: staff.isActive,
      discordUserId: staff.discordUserId,
      arriveeLe: staff.arriveeLe,
      essaiJusquAu: staff.essaiJusquAu,
      depart: staff.depart,
      departLe: staff.departLe,
    })
    .from(staff)
    .orderBy(...triOrdonne(staff));
}

export interface SemaineExcusee {
  staffId: number;
  /** Le lundi de la semaine. */
  lundi: string;
  motif: string | null;
}

/** Les semaines excusées dont le lundi tombe dans la période, bornes incluses. */
export async function excuseesEntre(debut: string, fin: string): Promise<SemaineExcusee[]> {
  return db
    .select({ staffId: semainesExcusees.staffId, lundi: semainesExcusees.lundi, motif: semainesExcusees.motif })
    .from(semainesExcusees)
    .where(and(gte(semainesExcusees.lundi, debut), lte(semainesExcusees.lundi, fin)))
    .orderBy(asc(semainesExcusees.lundi), asc(semainesExcusees.id));
}

export interface ContexteDuSuivi {
  /**
   * Le compte porte une fiche ACTIVE. Sans elle, l'admin ne le juge jamais (ni ✓ ni ✗) :
   * aucun écran ne doit lui rendre un verdict « il en a manqué 2 ».
   */
  ficheActive: boolean;
  /** Arrivée de la fiche active du compte, `null` sans fiche active. */
  arriveeLe: string | null;
  /** Les lundis excusés de cette fiche sur la période. */
  excusees: Set<string>;
}

/**
 * Ce qu'il faut pour juger les semaines d'un COMPTE comme le tableau de l'admin
 * (`suiviDesSemaines`) : l'arrivée de la fiche ACTIVE qui le porte, et ses semaines
 * excusées. Un compte sans fiche active est jugé sans arrivée ni excuse — c'est sa
 * ligne « compte sans fiche » dans l'admin. Lève, comme les autres lectures.
 */
export async function contexteDuCompte(discordUserId: string, debut: string, fin: string): Promise<ContexteDuSuivi> {
  const [fiche] = await db
    .select({ id: staff.id, arriveeLe: staff.arriveeLe })
    .from(staff)
    .where(and(eq(staff.discordUserId, discordUserId), eq(staff.isActive, true)))
    .limit(1);
  if (!fiche) return { ficheActive: false, arriveeLe: null, excusees: new Set() };
  const lignes = await db
    .select({ lundi: semainesExcusees.lundi })
    .from(semainesExcusees)
    .where(and(eq(semainesExcusees.staffId, fiche.id), gte(semainesExcusees.lundi, debut), lte(semainesExcusees.lundi, fin)));
  return { ficheActive: true, arriveeLe: fiche.arriveeLe, excusees: new Set(lignes.map((l) => l.lundi)) };
}

export interface DeuxiemeChance {
  staffId: number;
  /** Le lundi de la semaine donnée pour se rattraper. */
  lundi: string;
}

/** Les deuxièmes chances dont la semaine tombe dans la période, bornes incluses. */
export async function chancesEntre(debut: string, fin: string): Promise<DeuxiemeChance[]> {
  return db
    .select({ staffId: deuxiemesChances.staffId, lundi: deuxiemesChances.lundi })
    .from(deuxiemesChances)
    .where(and(gte(deuxiemesChances.lundi, debut), lte(deuxiemesChances.lundi, fin)))
    .orderBy(asc(deuxiemesChances.lundi), asc(deuxiemesChances.id));
}

/** `ecrit` : la ligne vient d'être créée ; `deja` : elle existait ; `fiche` : fiche introuvable ou désactivée. */
export type IssueEcriture = "ecrit" | "deja" | "fiche";

class FicheIndisponible extends Error {}

/** `FOR UPDATE` : MariaDB 10.11 ne connaît pas `FOR SHARE` (erreur 1064). */
async function exigerFicheActive(tx: Transaction, staffId: number): Promise<void> {
  const [fiche] = await tx
    .select({ active: staff.isActive })
    .from(staff)
    .where(eq(staff.id, staffId))
    .limit(1)
    .for("update");
  if (!fiche?.active) throw new FicheIndisponible();
}

/** Écrit (`ecrire` rend le nombre de lignes créées) si la fiche est active, sous verrou. */
async function inserer(staffId: number, ecrire: (tx: Transaction) => Promise<number>): Promise<IssueEcriture> {
  try {
    const n = await avecReprise(() =>
      db.transaction(async (tx) => {
        await exigerFicheActive(tx, staffId);
        return ecrire(tx);
      }),
    );
    return n > 0 ? "ecrit" : "deja";
  } catch (e) {
    if (e instanceof FicheIndisponible) return "fiche";
    throw e;
  }
}

/**
 * Excuse la semaine de ce membre. Une semaine déjà excusée garde son motif
 * (`INSERT IGNORE`, sur l'index unique fiche + lundi) : pour le changer, on retire
 * l'excuse puis on excuse de nouveau — deux gestes visibles, pas un écrasement.
 */
export async function excuser(staffId: number, lundi: string, motif: string | null): Promise<IssueEcriture> {
  return inserer(staffId, async (tx) => {
    const [res] = await tx.insert(semainesExcusees).ignore().values({ staffId, lundi, motif });
    return res.affectedRows;
  });
}

/** Retire l'excuse. Rend `true` si une ligne a été supprimée. */
export async function retirerExcuse(staffId: number, lundi: string): Promise<boolean> {
  const [res] = await avecReprise(() =>
    db.delete(semainesExcusees).where(and(eq(semainesExcusees.staffId, staffId), eq(semainesExcusees.lundi, lundi))),
  );
  return res.affectedRows > 0;
}

/** Donne une deuxième chance pour cette semaine (`INSERT IGNORE` sur fiche + lundi). */
export async function donnerChance(staffId: number, lundi: string): Promise<IssueEcriture> {
  return inserer(staffId, async (tx) => {
    const [res] = await tx.insert(deuxiemesChances).ignore().values({ staffId, lundi });
    return res.affectedRows;
  });
}

/** Retire la deuxième chance. Rend `true` si une ligne a été supprimée. */
export async function retirerChance(staffId: number, lundi: string): Promise<boolean> {
  const [res] = await avecReprise(() =>
    db.delete(deuxiemesChances).where(and(eq(deuxiemesChances.staffId, staffId), eq(deuxiemesChances.lundi, lundi))),
  );
  return res.affectedRows > 0;
}
