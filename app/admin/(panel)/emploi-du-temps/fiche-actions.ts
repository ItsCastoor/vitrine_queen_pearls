"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/permissions";
import { saveUpload, TYPES_IMAGE } from "@/lib/uploads";
import {
  ajouterPhotos,
  basculerPublication,
  enregistrerFiche,
  supprimerFiche,
  supprimerPhoto,
} from "@/lib/schedule/reports";

/**
 * Les photos d'une séance.
 *
 * Le texte, lui, est la DESCRIPTION de la séance — celle du créneau récurrent,
 * ou celle d'une exception quand on veut décrire un jour précis. Il n'y a donc
 * plus de second endroit où écrire : la modale publique montre la description et
 * ces photos.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Même forme que `Occurrence.key` : slot-<id>-<date>, extra-<id>, event-<id>. */
const CLE = /^(slot-\d+-\d{4}-\d{2}-\d{2}|extra-\d+|event-\d+)$/;

function revalider() {
  revalidatePath("/admin/emploi-du-temps");
  revalidatePath("/emploi-du-temps");
}

function entier(v: FormDataEntryValue | null): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Revenir sur la séance qu'on éditait, panneau ouvert. */
function retour(formData: FormData, suffixe = ""): string | null {
  const semaine = String(formData.get("semaine") ?? "");
  const cle = String(formData.get("occurrenceKey") ?? "");
  if (!ISO.test(semaine) || !CLE.test(cle)) return null;
  return `/admin/emploi-du-temps?semaine=${semaine}&seance=${cle}${suffixe}#panneau`;
}

/**
 * Lit les champs qui désignent la séance.
 *
 * `overrideId` n'est retenu que pour un ajout ponctuel : sur un créneau
 * récurrent, ce champ porte l'id de l'EXCEPTION, que `effacerException()`
 * supprime et réinsère à chaque annulation, modification ou rétablissement.
 * L'enregistrer ferait pointer la fiche vers une ligne effacée, et le garde-fou
 * de suppression deviendrait aveugle. La clé, elle, ne bouge jamais.
 */
function cible(formData: FormData) {
  const occurrenceKey = String(formData.get("occurrenceKey") ?? "");
  const date = String(formData.get("date") ?? "");
  if (!CLE.test(occurrenceKey) || !ISO.test(date)) return null;

  return {
    occurrenceKey,
    date,
    slotId: entier(formData.get("slotId")),
    overrideId: occurrenceKey.startsWith("extra-") ? entier(formData.get("overrideId")) : null,
  };
}

/**
 * Ajoute des photos à la séance.
 *
 * `bodySizeLimit` est un plafond de requête ENTIÈRE : un lot trop lourd est
 * rejeté par Next *avant* d'entrer dans l'action, donc hors de portée de tout
 * `try/catch`. Rien d'autre ne voyage avec les fichiers, précisément pour que
 * cet échec ne puisse rien faire perdre. Une photo refusée individuellement ne
 * fait pas perdre les autres ; leur nombre est rapporté dans l'URL de retour
 * plutôt qu'enterré dans les journaux du serveur.
 */
export async function ajouterPhotosAction(formData: FormData): Promise<void> {
  await requirePermission("emploi-du-temps");

  const ou = cible(formData);
  if (!ou) return;

  // Un champ de fichier vide envoie un File de taille nulle : on l'écarte
  // plutôt que d'écrire un fichier de zéro octet.
  const fichiers = formData
    .getAll("images")
    .filter((f): f is File => f instanceof File && f.size > 0);

  if (fichiers.length === 0) {
    const destination = retour(formData);
    if (destination) redirect(destination);
    return;
  }

  const urls: string[] = [];
  let refusees = 0;
  for (const f of fichiers) {
    try {
      const enregistre = await saveUpload(f, "seances", TYPES_IMAGE);
      urls.push(enregistre.url);
    } catch (err) {
      refusees += 1;
      console.error("[seance] photo refusée :", f.name, err);
    }
  }

  // La fiche ne naît qu'avec sa première photo : un envoi entièrement refusé
  // (un lot de .heic, par exemple) laissait sinon une ligne à zéro photo, qui
  // faisait passer l'activité pour porteuse d'un compte rendu et bloquait sa
  // suppression derrière un avertissement parlant de « ses 0 photo ».
  if (urls.length > 0) {
    const reportId = await enregistrerFiche(ou);
    await ajouterPhotos(reportId, urls);
  }

  revalider();
  const destination = retour(formData, refusees > 0 ? `&photos=${refusees}` : "");
  if (destination) redirect(destination);
}

/** Montre ou cache les photos aux visiteurs, sans les supprimer. */
export async function basculerPhotosAction(formData: FormData): Promise<void> {
  await requirePermission("emploi-du-temps");

  const reportId = entier(formData.get("reportId"));
  if (!reportId) return;

  await basculerPublication(reportId, formData.get("publier") === "oui");
  revalider();
}

export async function supprimerPhotoAction(formData: FormData): Promise<void> {
  await requirePermission("emploi-du-temps");

  const photoId = entier(formData.get("photoId"));
  const reportId = entier(formData.get("reportId"));
  if (!photoId || !reportId) return;

  await supprimerPhoto(photoId, reportId);
  revalider();
}

/** Retire toutes les photos de la séance. Geste explicite. */
export async function supprimerFicheAction(formData: FormData): Promise<void> {
  await requirePermission("emploi-du-temps");

  const reportId = entier(formData.get("reportId"));
  if (!reportId) return;

  await supprimerFiche(reportId);
  revalider();
}
