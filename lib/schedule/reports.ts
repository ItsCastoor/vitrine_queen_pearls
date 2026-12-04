import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { scheduleReports, scheduleReportImages } from "@/lib/db/schema";

/**
 * Les photos d'une séance.
 *
 * Attachées à UNE occurrence, désignée par sa clé stable. Le TEXTE, lui, est la
 * description de la séance : il n'y a pas de second endroit où écrire.
 *
 * Une fiche ne disparaît jamais d'elle-même : c'est au contraire elle qui
 * empêche de supprimer ce à quoi elle tient, et c'est ce qui permet à
 * l'historique des semaines passées de rester consultable indéfiniment.
 */

export interface Photo {
  id: number;
  url: string;
  caption: string | null;
}

export interface Fiche {
  id: number;
  occurrenceKey: string;
  date: string;
  isPublished: boolean;
  photos: Photo[];
}

function versPhoto(r: typeof scheduleReportImages.$inferSelect): Photo {
  return { id: r.id, url: r.url, caption: r.caption };
}

/**
 * Les fiches d'un lot d'occurrences, indexées par clé. Une requête, pas sept.
 *
 * Une lecture qui échoue rend un index vide, elle ne remonte pas.
 *
 * Pourquoi : ces tables s'installent par un script à part (`db:setup-reports`).
 * Entre un déploiement et son exécution, la requête répond « Table doesn't
 * exist » — et l'emploi du temps, qui s'affichait très bien avant qu'il existe
 * des photos, tombait alors tout entier. Les lectures du programme dégradent
 * déjà pour cette raison exacte ; celle-ci ne le faisait pas. Une photo
 * manquante ne justifie pas d'emporter la page qui la contient.
 *
 * L'échec est journalisé : dégrader en silence est une chose, le cacher à qui
 * exploite le site en est une autre. Les ÉCRITURES, elles, ne dégradent pas.
 */
export async function fichesDe(cles: string[], publieesSeulement = false): Promise<Map<string, Fiche>> {
  try {
    return await lireFiches(cles, publieesSeulement);
  } catch (err) {
    console.error("[seance] lecture des fiches impossible, on affiche sans photos :", err);
    return new Map<string, Fiche>();
  }
}

async function lireFiches(cles: string[], publieesSeulement: boolean): Promise<Map<string, Fiche>> {
  const index = new Map<string, Fiche>();
  if (cles.length === 0) return index;

  const conditions = [inArray(scheduleReports.occurrenceKey, cles)];
  if (publieesSeulement) conditions.push(eq(scheduleReports.isPublished, true));

  const lignes = await db
    .select()
    .from(scheduleReports)
    .where(and(...conditions));
  if (lignes.length === 0) return index;

  const photos = await db
    .select()
    .from(scheduleReportImages)
    .where(inArray(scheduleReportImages.reportId, lignes.map((l) => l.id)))
    .orderBy(asc(scheduleReportImages.sortOrder), asc(scheduleReportImages.id));

  for (const l of lignes) {
    index.set(l.occurrenceKey, {
      id: l.id,
      occurrenceKey: l.occurrenceKey,
      date: l.date,
      isPublished: l.isPublished,
      photos: photos.filter((p) => p.reportId === l.id).map(versPhoto),
    });
  }
  return index;
}

export async function ficheDe(occurrenceKey: string): Promise<Fiche | null> {
  return (await fichesDe([occurrenceKey])).get(occurrenceKey) ?? null;
}

/**
 * Crée la fiche d'une occurrence si elle n'existe pas, et renvoie son id.
 *
 * Une seule fiche par occurrence — la contrainte d'unicité le garantit en base.
 * Elle ne sert plus qu'à rattacher des photos : le texte, c'est la description
 * de la séance.
 */
export async function enregistrerFiche(entree: {
  occurrenceKey: string;
  date: string;
  slotId: number | null;
  overrideId: number | null;
}): Promise<number> {
  const existante = await db
    .select({ id: scheduleReports.id })
    .from(scheduleReports)
    .where(eq(scheduleReports.occurrenceKey, entree.occurrenceKey))
    .limit(1);

  if (existante.length > 0) {
    await db
      .update(scheduleReports)
      .set({ date: entree.date, slotId: entree.slotId, overrideId: entree.overrideId })
      .where(eq(scheduleReports.id, existante[0].id));
    return existante[0].id;
  }

  const [res] = await db.insert(scheduleReports).values(entree);
  return Number(res.insertId);
}

export async function ajouterPhotos(reportId: number, urls: string[]): Promise<void> {
  if (urls.length === 0) return;

  // On empile après les existantes plutôt que de renuméroter : l'ordre déjà
  // choisi ne doit pas bouger parce qu'on ajoute une photo.
  const [dernier] = await db
    .select({ sortOrder: scheduleReportImages.sortOrder })
    .from(scheduleReportImages)
    .where(eq(scheduleReportImages.reportId, reportId))
    .orderBy(desc(scheduleReportImages.sortOrder))
    .limit(1);

  const depart = (dernier?.sortOrder ?? -1) + 1;
  await db.insert(scheduleReportImages).values(
    urls.map((url, i) => ({ reportId, url, sortOrder: depart + i })),
  );
}

/** Montre ou cache les photos aux visiteurs, sans rien supprimer. */
export async function basculerPublication(id: number, publier: boolean): Promise<void> {
  await db.update(scheduleReports).set({ isPublished: publier }).where(eq(scheduleReports.id, id));
}

/**
 * Retire une photo de la fiche. Le fichier reste sur le disque.
 *
 * Si c'était la dernière, la fiche disparaît avec elle. UNE FICHE SANS PHOTO NE
 * DOIT PAS EXISTER : elle ne porte rien d'autre, et une ligne vide mentait de
 * trois façons. Le panneau basculait sur « un compte rendu a été écrit […] ses
 * 0 photo » et refusait la suppression de l'activité ; le garde-fou la comptait ;
 * et une fiche masquée devenue vide perdait son interrupteur tout en gardant son
 * `is_published = 0`, si bien que les photos ajoutées plus tard naissaient
 * invisibles au public sans que rien ne le dise.
 */
export async function supprimerPhoto(id: number, reportId: number): Promise<void> {
  await db
    .delete(scheduleReportImages)
    .where(and(eq(scheduleReportImages.id, id), eq(scheduleReportImages.reportId, reportId)));

  const restantes = await db
    .select({ id: scheduleReportImages.id })
    .from(scheduleReportImages)
    .where(eq(scheduleReportImages.reportId, reportId))
    .limit(1);
  if (restantes.length === 0) await supprimerFiche(reportId);
}

/** Supprime la fiche et ses photos. Geste explicite, jamais automatique. */
export async function supprimerFiche(id: number): Promise<void> {
  await db.delete(scheduleReportImages).where(eq(scheduleReportImages.reportId, id));
  await db.delete(scheduleReports).where(eq(scheduleReports.id, id));
}

/* ─── Garde-fous de suppression ───────────────────────────────────────────── */

/**
 * Combien de fiches tiennent à ce créneau récurrent.
 *
 * Sert à refuser une suppression qui emporterait des photos : on préfère
 * demander confirmation plutôt que d'effacer un souvenir en silence.
 */
export async function nbFichesDuCreneau(slotId: number): Promise<number> {
  const lignes = await db
    .select({ id: scheduleReports.id })
    .from(scheduleReports)
    .where(eq(scheduleReports.slotId, slotId));
  return lignes.length;
}

/**
 * Efface les fiches attachées à une activité ponctuelle qu'on supprime.
 *
 * Appelé seulement après confirmation explicite : on ne laisse pas de fiche
 * orpheline derrière une occurrence qui n'existera plus jamais — `extra-12` ne
 * sera jamais réattribué.
 */
export async function supprimerFichesDeLException(overrideId: number): Promise<void> {
  const lignes = await db
    .select({ id: scheduleReports.id })
    .from(scheduleReports)
    .where(eq(scheduleReports.overrideId, overrideId));
  for (const l of lignes) await supprimerFiche(l.id);
}

/**
 * Combien de PHOTOS tiennent à cette activité ponctuelle.
 *
 * Des photos, et non des fiches. Le panneau montre la demande de confirmation
 * quand il en compte au moins une ; si le garde-fou comptait des fiches, une
 * ligne restée sans photo mettait les deux en désaccord — le panneau rendait le
 * bouton de suppression ordinaire, sans `confirme`, et l'action le refusait en
 * redirigeant vers le même écran. L'activité devenait insupprimable, en
 * silence, et aucun bouton visible ne portait plus la confirmation.
 *
 * Les deux côtés doivent donc compter la même chose.
 */
export async function nbPhotosDeLException(overrideId: number): Promise<number> {
  const lignes = await db
    .select({ id: scheduleReportImages.id })
    .from(scheduleReportImages)
    .innerJoin(scheduleReports, eq(scheduleReportImages.reportId, scheduleReports.id))
    .where(eq(scheduleReports.overrideId, overrideId));
  return lignes.length;
}
