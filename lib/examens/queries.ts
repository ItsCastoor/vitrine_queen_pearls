import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { examItems, exams, staff } from "@/lib/db/schema";
import { avecReprise } from "@/lib/membre/reprise";
import { estNiveau, normaliserNiveau, type NiveauId } from "@/lib/niveaux";
import {
  bilanDeLaGrille,
  bilanDepuisCompteurs,
  lireAppreciation,
  lireResultat,
  niveauApresValidation,
  verifierResultat,
  type AppreciationId,
  type Bilan,
  type MotifDeRefus,
  type ResultatId,
} from "./core";
import { grillePourNiveau } from "./grille";

/**
 * Lectures et écritures des examens. Les lectures LÈVENT (une liste vide se lirait « aucun examen »),
 * les écritures sont atomiques et rejouées si InnoDB sacrifie la transaction (`avecReprise`).
 *
 * Règles d'écriture qui ne se devinent pas :
 * - **Le serveur recalcule tout** : la note vue pendant la saisie n'est qu'un confort. Les
 *   appréciations reçues sont relues (`lireAppreciation`), seules les lignes DE CET examen sont
 *   touchées, et le droit de poser « validé » se juge sur les lignes telles qu'elles sont en base
 *   APRÈS écriture, jamais sur ce que le formulaire prétend.
 * - **Un examen validé est verrouillé** : plus de notes, plus de suppression, tant qu'on ne l'a pas
 *   rouvert. Sans cela on pouvait retoucher les notes d'un examen déjà couronné d'un diplôme.
 * - **Les appréciations sont enregistrées même quand le résultat est refusé** : refuser « validé »
 *   (grille incomplète, moins de 10) ne doit pas jeter une demi-heure de notation.
 * - **Valider monte le niveau de la fiche UNE fois**, dans la même transaction que le résultat
 *   (`validated_at` le date) : un niveau sans résultat, ou un résultat sans niveau, ne peut pas exister.
 *   Jamais de baisse (`niveauApresValidation`) ; rouvrir ne baisse pas non plus.
 * - Verrous : l'examen d'abord, puis la fiche.
 */

export interface ExamenListe {
  id: number;
  staffId: number;
  nom: string;
  level: string;
  examDate: string;
  result: ResultatId | null;
  withGrid: boolean;
  manualNoteTenths: number | null;
  validatedAt: Date | null;
  diplomaSentAt: Date | null;
  /** Un envoi a été lancé sans être confirmé ni rendu : interrompu, ou encore en route. */
  envoiReserve: boolean;
  bilan: Bilan;
}

export async function listeDesExamens(): Promise<ExamenListe[]> {
  const [rows, comptes] = await Promise.all([
    db
      .select({
        id: exams.id,
        staffId: exams.staffId,
        nom: staff.name,
        level: exams.level,
        examDate: exams.examDate,
        result: exams.result,
        withGrid: exams.withGrid,
        manualNoteTenths: exams.manualNoteTenths,
        validatedAt: exams.validatedAt,
        diplomaSentAt: exams.diplomaSentAt,
        diplomaMessageId: exams.diplomaMessageId,
      })
      .from(exams)
      .innerJoin(staff, eq(staff.id, exams.staffId))
      .orderBy(desc(exams.examDate), desc(exams.id)),
    db
      .select({
        examId: examItems.examId,
        lignes: sql<number>`COUNT(*)`,
        notees: sql<number>`SUM(CASE WHEN ${examItems.rating} IS NULL THEN 0 ELSE 1 END)`,
        points: sql<number>`SUM(CASE ${examItems.rating} WHEN 'acquis' THEN 2 WHEN 'en_cours' THEN 1 ELSE 0 END)`,
      })
      .from(examItems)
      .groupBy(examItems.examId),
  ]);
  const parExamen = new Map(comptes.map((c) => [c.examId, c]));
  return rows.map((r) => {
    const c = parExamen.get(r.id);
    const { diplomaMessageId, ...ligne } = r;
    return {
      ...ligne,
      envoiReserve: diplomaMessageId === ENVOI_RESERVE,
      result: lireResultat(r.result),
      bilan: bilanDepuisCompteurs(Number(c?.lignes ?? 0), Number(c?.notees ?? 0), Number(c?.points ?? 0)),
    };
  });
}

export interface LigneExamen {
  id: number;
  /** Le numéro de la ligne dans la grille du club (`exam_items.sort_order`) : la clé du formulaire. */
  numero: number;
  label: string;
  kind: "base" | "figure";
  rating: AppreciationId | null;
}

export interface ExamenComplet {
  id: number;
  staffId: number;
  level: NiveauId;
  examDate: string;
  evaluator: string | null;
  horse: string | null;
  place: string | null;
  observations: string | null;
  result: ResultatId | null;
  withGrid: boolean;
  manualNoteTenths: number | null;
  validatedAt: Date | null;
  diplomaSentAt: Date | null;
  /** Un envoi a été lancé sans être confirmé ni rendu : interrompu, ou encore en route. */
  envoiReserve: boolean;
  updatedAt: Date;
  fiche: { nom: string; niveau: string | null; active: boolean; discordUserId: string | null };
  lignes: LigneExamen[];
}

export async function examenComplet(id: number): Promise<ExamenComplet | null> {
  const [e] = await db
    .select({
      id: exams.id,
      staffId: exams.staffId,
      level: exams.level,
      examDate: exams.examDate,
      evaluator: exams.evaluator,
      horse: exams.horse,
      place: exams.place,
      observations: exams.observations,
      result: exams.result,
      withGrid: exams.withGrid,
      manualNoteTenths: exams.manualNoteTenths,
      validatedAt: exams.validatedAt,
      diplomaSentAt: exams.diplomaSentAt,
      diplomaMessageId: exams.diplomaMessageId,
      updatedAt: exams.updatedAt,
      nom: staff.name,
      niveau: staff.niveau,
      active: staff.isActive,
      discordUserId: staff.discordUserId,
    })
    .from(exams)
    .innerJoin(staff, eq(staff.id, exams.staffId))
    .where(eq(exams.id, id))
    .limit(1);
  if (!e) return null;
  // Un niveau d'examen illisible en base (écrit à la main) : l'examen n'est pas servi plutôt que mal compris.
  if (!estNiveau(e.level)) throw new Error(`Examen ${id} : niveau « ${e.level} » inconnu.`);

  const items = await db
    .select()
    .from(examItems)
    .where(eq(examItems.examId, id))
    .orderBy(asc(examItems.sortOrder), asc(examItems.id));

  return {
    id: e.id,
    staffId: e.staffId,
    level: e.level,
    examDate: e.examDate,
    evaluator: e.evaluator,
    horse: e.horse,
    place: e.place,
    observations: e.observations,
    result: lireResultat(e.result),
    withGrid: e.withGrid,
    manualNoteTenths: e.manualNoteTenths,
    validatedAt: e.validatedAt,
    diplomaSentAt: e.diplomaSentAt,
    envoiReserve: e.diplomaMessageId === ENVOI_RESERVE,
    updatedAt: e.updatedAt,
    fiche: { nom: e.nom, niveau: e.niveau, active: e.active, discordUserId: e.discordUserId },
    lignes: items.map((i) => ({
      id: i.id,
      numero: i.sortOrder,
      label: i.label,
      kind: i.kind === "base" ? "base" : "figure",
      rating: lireAppreciation(i.rating),
    })),
  };
}

/** Les fiches qui peuvent passer un examen : les actives, par nom. */
export async function fichesPourExamen(): Promise<{ id: number; nom: string; niveau: string | null }[]> {
  const rows = await db
    .select({ id: staff.id, nom: staff.name, niveau: staff.niveau })
    .from(staff)
    .where(eq(staff.isActive, true))
    .orderBy(asc(staff.name));
  return rows;
}

/** La fiche d'un examen à créer : son niveau (celui qu'elle doit passer) et si elle est active. */
export async function ficheExamen(id: number): Promise<{ niveau: string | null; active: boolean } | null> {
  const [f] = await db.select({ niveau: staff.niveau, active: staff.isActive }).from(staff).where(eq(staff.id, id)).limit(1);
  return f ?? null;
}

/* ─── Écritures ───────────────────────────────────────────────────────────── */

export interface SaisieExamen {
  examDate: string;
  evaluator: string | null;
  horse: string | null;
  place: string | null;
  observations: string | null;
  /** Reprise sans grille seulement : la note du procès-verbal, en dixièmes. */
  manualNoteTenths: number | null;
  /**
   * Les appréciations reçues, par NUMÉRO de ligne (1 à 23, voir `grille.ts` ; `exam_items.sort_order`).
   * Une ligne absente d'ici ne bouge pas ; un numéro qui n'est pas dans la grille de l'examen est ignoré.
   */
  notes: ReadonlyMap<number, AppreciationId | null>;
  resultat: ResultatId | null;
}

export interface NouvelExamen {
  staffId: number;
  level: NiveauId;
  /** Faux : un examen déjà passé avant le site, repris sans grille (verdict, note facultative). */
  withGrid: boolean;
  saisie: SaisieExamen;
}

export type IssueEnregistrement =
  | { ok: false; motif: "introuvable" | "verrouille" }
  /** Tout est enregistré SAUF le résultat, refusé pour `motif`. */
  | { ok: false; motif: MotifDeRefus; enregistre: true }
  | {
      ok: true;
      /** Posé à l'instant : le niveau de la fiche vient (peut-être) de monter. */
      valideMaintenant: boolean;
      niveau: NiveauId | null;
      compte: string | null;
      ficheActive: boolean;
    };

export type IssueCreation =
  | { ok: false; motif: "fiche" }
  | { ok: false; motif: "grille-absente" }
  /** L'examen EXISTE (grille et appréciations écrites) ; seul le résultat a été refusé. */
  | { ok: false; motif: MotifDeRefus; enregistre: true; id: number }
  | (Extract<IssueEnregistrement, { ok: true }> & { id: number });

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Ce que `conclure` rend : le résultat est posé, ou refusé APRÈS que tout le reste a été écrit. */
type Conclusion = Exclude<IssueEnregistrement, { motif: "introuvable" | "verrouille" }>;

/**
 * Ce que l'enregistrement et la création ont en commun, DANS la transaction : juger le résultat sur les
 * lignes telles qu'elles sont APRÈS écriture, écrire l'en-tête et le verdict, et — si « validé » vient
 * d'être posé — faire monter le niveau de la fiche (jamais plus bas que ce qu'elle a). Verrous : l'examen
 * d'abord (déjà tenu par l'appelant), puis la fiche.
 */
async function conclure(
  tx: Transaction,
  e: { id: number; staffId: number; level: string; withGrid: boolean; result: string | null },
  apres: readonly { rating: AppreciationId | null }[],
  s: SaisieExamen,
): Promise<Conclusion> {
  const manuelle = e.withGrid ? null : s.manualNoteTenths;
  const verdict = verifierResultat(s.resultat, { avecGrille: e.withGrid, lignes: apres, noteManuelleDixiemes: manuelle });
  const resultat = verdict.ok ? s.resultat : lireResultat(e.result);
  const valideMaintenant = verdict.ok && resultat === "valide";

  await tx
    .update(exams)
    .set({
      examDate: s.examDate,
      evaluator: s.evaluator,
      horse: s.horse,
      place: s.place,
      observations: s.observations,
      manualNoteTenths: manuelle,
      result: resultat,
      ...(valideMaintenant ? { validatedAt: sql`CURRENT_TIMESTAMP` } : {}),
    })
    .where(eq(exams.id, e.id));

  if (!verdict.ok) return { ok: false, motif: verdict.motif, enregistre: true };
  if (!valideMaintenant) return { ok: true, valideMaintenant: false, niveau: null, compte: null, ficheActive: false };

  // Valider fait passer la fiche au niveau d'au-dessus — jamais plus bas que ce qu'elle a.
  const [fiche] = await tx
    .select({ niveau: staff.niveau, compte: staff.discordUserId, active: staff.isActive })
    .from(staff)
    .where(eq(staff.id, e.staffId))
    .limit(1)
    .for("update");
  const niveau = niveauApresValidation(fiche?.niveau, e.level as NiveauId);
  if (fiche && normaliserNiveau(fiche.niveau) !== niveau) {
    await tx.update(staff).set({ niveau }).where(eq(staff.id, e.staffId));
  }
  return { ok: true, valideMaintenant: true, niveau, compte: fiche?.compte ?? null, ficheActive: fiche?.active ?? false };
}

/**
 * Crée l'examen ET l'enregistre d'un seul geste : c'est la page du document du club, qu'on remplit d'un
 * bout à l'autre puis qu'on envoie. La grille du NIVEAU examiné est PHOTOGRAPHIÉE depuis `grillePourNiveau`
 * (aucune dépendance au Dictionnaire ; un niveau dont le club n'a pas fourni la grille est refusé :
 * `grille-absente`, rien n'est écrit), les appréciations sont écrites avec, puis le résultat est jugé comme à l'enregistrement.
 * Tout est dans UNE transaction : un refus du verdict laisse l'examen créé avec ses notes (`enregistre`),
 * jamais un examen à moitié écrit.
 */
export async function creerExamen(e: NouvelExamen): Promise<IssueCreation> {
  return avecReprise(() =>
    db.transaction(async (tx): Promise<IssueCreation> => {
      const [fiche] = await tx.select({ active: staff.isActive }).from(staff).where(eq(staff.id, e.staffId)).limit(1).for("update");
      if (!fiche || !fiche.active) return { ok: false, motif: "fiche" };
      const grille = e.withGrid ? grillePourNiveau(e.level) : null;
      if (e.withGrid && grille === null) return { ok: false, motif: "grille-absente" };

      const s = e.saisie;
      const [res] = await tx.insert(exams).values({
        staffId: e.staffId,
        level: e.level,
        examDate: s.examDate,
        evaluator: s.evaluator,
        horse: s.horse,
        place: s.place,
        observations: s.observations,
        withGrid: e.withGrid,
        manualNoteTenths: e.withGrid ? null : s.manualNoteTenths,
      });
      const id = Number(res.insertId);

      const lignes = grille
        ? grille.map((l) => ({ examId: id, label: l.label, kind: l.kind, sortOrder: l.numero, rating: s.notes.get(l.numero) ?? null }))
        : [];
      if (lignes.length > 0) await tx.insert(examItems).values(lignes);

      const issue = await conclure(tx, { id, staffId: e.staffId, level: e.level, withGrid: e.withGrid, result: null }, lignes, s);
      return { ...issue, id };
    }),
  );
}

export async function enregistrerExamen(id: number, s: SaisieExamen): Promise<IssueEnregistrement> {
  return avecReprise(() =>
    db.transaction(async (tx): Promise<IssueEnregistrement> => {
      const [e] = await tx.select().from(exams).where(eq(exams.id, id)).limit(1).for("update");
      if (!e) return { ok: false, motif: "introuvable" };
      if (e.validatedAt !== null) return { ok: false, motif: "verrouille" };

      // Les lignes de CET examen seulement : un numéro d'une autre grille est ignoré.
      const lignes = await tx.select().from(examItems).where(eq(examItems.examId, id));
      const apres = lignes.map((l) => ({
        id: l.id,
        avant: lireAppreciation(l.rating),
        rating: s.notes.has(l.sortOrder) ? s.notes.get(l.sortOrder)! : lireAppreciation(l.rating),
      }));
      for (const l of apres) {
        if (l.rating !== l.avant) await tx.update(examItems).set({ rating: l.rating }).where(and(eq(examItems.id, l.id), eq(examItems.examId, id)));
      }

      return conclure(tx, { id, staffId: e.staffId, level: e.level, withGrid: e.withGrid, result: e.result }, apres, s);
    }),
  );
}

export type IssueSimple =
  | { ok: true }
  | { ok: false; motif: "introuvable" | "verrouille" | "non-valide" | "deja-ouvert" };

/** Rouvre un examen validé : plus de résultat, plus de verrou. Le niveau de la fiche n'est PAS baissé. */
export async function rouvrirExamen(id: number): Promise<IssueSimple> {
  return avecReprise(() =>
    db.transaction(async (tx): Promise<IssueSimple> => {
      const [e] = await tx.select({ validatedAt: exams.validatedAt }).from(exams).where(eq(exams.id, id)).limit(1).for("update");
      if (!e) return { ok: false, motif: "introuvable" };
      if (e.validatedAt === null) return { ok: false, motif: "deja-ouvert" };
      await tx.update(exams).set({ validatedAt: null, result: null }).where(eq(exams.id, id));
      return { ok: true };
    }),
  );
}

export async function supprimerExamen(id: number): Promise<IssueSimple> {
  return avecReprise(() =>
    db.transaction(async (tx): Promise<IssueSimple> => {
      const [e] = await tx.select({ validatedAt: exams.validatedAt }).from(exams).where(eq(exams.id, id)).limit(1).for("update");
      if (!e) return { ok: false, motif: "introuvable" };
      if (e.validatedAt !== null) return { ok: false, motif: "verrouille" };
      await tx.delete(exams).where(eq(exams.id, id));
      return { ok: true };
    }),
  );
}

/* ─── L'envoi du diplôme : réserver, envoyer, confirmer ou rendre ───────────── */

/** Ce que `diploma_message_id` porte pendant qu'un envoi est en route : la réservation. */
export const ENVOI_RESERVE = "reservation";
/** Un envoi (réservé ou fini) de moins d'une minute fait refuser un second geste, renvoi coché ou non. */
export const DELAI_ENVOI_SECONDES = 60;

export interface EnvoiPrecedent {
  envoyeLe: Date | null;
  messageId: string | null;
}

export type IssueReservation =
  | { ok: true; precedent: EnvoiPrecedent }
  | { ok: false; motif: "introuvable" | "non-valide" | "deja-envoye" | "envoi-en-cours" };

/**
 * Réserve l'envoi AVANT de poster, sous verrou : deux sessions qui cliquent ensemble ne postent plus
 * deux diplômes (un « déjà envoyé » lu puis écrit après le POST ne protégeait que d'un double clic dans
 * un seul onglet). Même principe que les rappels : un doublon dans le salon ne se rattrape pas, un
 * envoi manqué si. L'âge se mesure par la base elle-même, pour ne pas dépendre de deux horloges.
 */
export async function reserverEnvoiDiplome(id: number, renvoi: boolean): Promise<IssueReservation> {
  return avecReprise(() =>
    db.transaction(async (tx): Promise<IssueReservation> => {
      const [e] = await tx
        .select({
          validatedAt: exams.validatedAt,
          envoyeLe: exams.diplomaSentAt,
          messageId: exams.diplomaMessageId,
          age: sql<number | null>`TIMESTAMPDIFF(SECOND, ${exams.diplomaSentAt}, CURRENT_TIMESTAMP)`,
        })
        .from(exams)
        .where(eq(exams.id, id))
        .limit(1)
        .for("update");
      if (!e) return { ok: false, motif: "introuvable" };
      if (e.validatedAt === null) return { ok: false, motif: "non-valide" };
      if (e.envoyeLe !== null) {
        if (e.age !== null && Number(e.age) < DELAI_ENVOI_SECONDES) return { ok: false, motif: "envoi-en-cours" };
        if (!renvoi) return { ok: false, motif: "deja-envoye" };
      }
      await tx
        .update(exams)
        .set({ diplomaSentAt: sql`CURRENT_TIMESTAMP`, diplomaMessageId: ENVOI_RESERVE })
        .where(eq(exams.id, id));
      return { ok: true, precedent: { envoyeLe: e.envoyeLe, messageId: e.messageId } };
    }),
  );
}

/** Le diplôme est dans le salon : la réservation devient l'envoi (message retrouvable). */
export async function confirmerEnvoiDiplome(id: number, messageId: string | null): Promise<void> {
  await db
    .update(exams)
    .set({ diplomaMessageId: messageId })
    .where(and(eq(exams.id, id), eq(exams.diplomaMessageId, ENVOI_RESERVE)));
}

/**
 * L'envoi n'a pas eu lieu : on rend la réservation, l'état d'avant revient. Ne lève pas ; rend `false`
 * si la base n'a pas pu la rendre (l'examen resterait marqué « envoyé » : l'appelant le DIT).
 */
export async function rendreEnvoiDiplome(id: number, precedent: EnvoiPrecedent): Promise<boolean> {
  try {
    await db
      .update(exams)
      .set({ diplomaSentAt: precedent.envoyeLe, diplomaMessageId: precedent.messageId })
      .where(and(eq(exams.id, id), eq(exams.diplomaMessageId, ENVOI_RESERVE)));
    return true;
  } catch (err) {
    console.error("[diplomes] réservation non rendue (l'examen paraîtra « envoyé »)", err);
    return false;
  }
}

/** Le bilan d'un examen chargé, pour l'afficher sans le recalculer à la main côté page. */
export function bilanDe(e: Pick<ExamenComplet, "lignes">): Bilan {
  return bilanDeLaGrille(e.lignes);
}
