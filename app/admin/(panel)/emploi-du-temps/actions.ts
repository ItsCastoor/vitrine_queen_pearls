"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { scheduleOverrides, scheduleSlots } from "@/lib/db/schema";
import { requirePermission } from "@/lib/auth/permissions";
import { isCategoryId } from "@/lib/schedule/categories";
import { nbPhotosDeLException, supprimerFichesDeLException } from "@/lib/schedule/reports";
import { enregistrerMentions, memesMentions } from "@/lib/schedule/mentions";
import { rolesMentionnables } from "@/lib/schedule/mentions-env";

/**
 * Exceptions du planning : tout ce qui modifie UNE semaine sans toucher au
 * créneau récurrent.
 *
 * Une exception est identifiée par le couple (créneau, date). On écrit donc
 * toujours en « remplace s'il existe, sinon insère » : deux annulations
 * successives de la même séance ne doivent pas empiler deux lignes.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HEURE = /^\d{2}:\d{2}$/;

function revalider() {
  revalidatePath("/admin/emploi-du-temps");
  revalidatePath("/emploi-du-temps");
}

/**
 * Qui prévenir, tel que le formulaire le dit (cases `mentions`).
 *
 * Seuls passent « tout le serveur » et les rôles de `DISCORD_ROLES_MENTIONNABLES` :
 * une requête fabriquée à la main ne peut pas ouvrir une autre mention. Rien de
 * coché donne `null`, c'est-à-dire « ne rien dire » (le choix du créneau, ou le
 * réglage du site) — jamais « ne prévenir personne ».
 */
function mentionsDuFormulaire(formData: FormData): string | null {
  return enregistrerMentions(formData.getAll("mentions").map(String), rolesMentionnables());
}

/**
 * Semaine d'où vient le formulaire, pour y revenir.
 *
 * Annuler ou modifier laisse le panneau ouvert : l'administratrice voit le
 * résultat de son geste sur la séance qu'elle regardait. Ajouter ou supprimer
 * change en revanche la sélection elle-même, et il faut alors une destination.
 */
function semaineDe(formData: FormData): string | null {
  const v = String(formData.get("semaine") ?? "").trim();
  return ISO.test(v) ? v : null;
}

/**
 * Renvoie sur le formulaire en disant pourquoi rien n'a été écrit.
 *
 * Un `return` muet est le pire des refus : le bouton se réarme, l'écran ne
 * bouge pas, et on en conclut que l'application ne répond plus. Un titre fait
 * d'espaces satisfait le `required` du navigateur et arrivait ici pour rien.
 */
function refuser(formData: FormData, motif: "titre" | "heure", ou: string): void {
  const semaine = semaineDe(formData);
  if (!semaine) return;
  redirect(`/admin/emploi-du-temps?semaine=${semaine}&${ou}&erreur=${motif}#panneau`);
}

/** Supprime l'exception d'une occurrence : la séance redevient celle du créneau. */
async function effacerException(slotId: number, date: string) {
  await db
    .delete(scheduleOverrides)
    .where(and(eq(scheduleOverrides.slotId, slotId), eq(scheduleOverrides.date, date)));
}

export async function cancelOccurrence(formData: FormData): Promise<void> {
  await requirePermission("emploi-du-temps");

  const slotId = Number(formData.get("slotId"));
  const date = String(formData.get("date") ?? "");
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 191) || null;
  if (!Number.isInteger(slotId) || !ISO.test(date)) return;

  await effacerException(slotId, date);
  await db.insert(scheduleOverrides).values({ slotId, date, action: "cancel", reason });
  revalider();
}

export async function replaceOccurrence(formData: FormData): Promise<void> {
  await requirePermission("emploi-du-temps");

  const slotId = Number(formData.get("slotId"));
  const date = String(formData.get("date") ?? "");
  if (!Number.isInteger(slotId) || !ISO.test(date)) return;

  const texte = (cle: string, max = 191) => {
    const v = String(formData.get(cle) ?? "").trim();
    return v ? v.slice(0, max) : null;
  };
  const heure = (cle: string) => {
    const v = String(formData.get(cle) ?? "").trim();
    return HEURE.test(v) ? v : null;
  };
  const cat = String(formData.get("category") ?? "").trim();

  // Le formulaire montre le choix COURANT de la séance, qui est celui du créneau tant
  // qu'aucune exception n'en pose un autre. Renvoyé tel quel, il figeait une COPIE dans
  // l'exception : modifier le titre d'une semaine suffisait à décrocher cette séance
  // du créneau, dont un changement ultérieur ne l'atteignait plus. Un choix identique
  // à celui du créneau n'est donc pas enregistré : l'exception reste muette sur ce point.
  const [creneau] = await db
    .select({ mentions: scheduleSlots.mentions })
    .from(scheduleSlots)
    .where(eq(scheduleSlots.id, slotId))
    .limit(1);
  const choisi = mentionsDuFormulaire(formData);

  await effacerException(slotId, date);
  await db.insert(scheduleOverrides).values({
    slotId,
    date,
    action: "replace",
    // Un champ laissé vide vaut « garder la valeur du créneau », pas « effacer » :
    // c'est `core.ts` qui retombe sur l'original quand la colonne est nulle.
    //
    // Et il faut que cela reste ainsi. C'est le SEUL moyen de ramener un champ
    // au programme récurrent en gardant les autres modifiés — il n'existe aucun
    // effacement champ par champ, et « Rétablir la séance d'origine » emporte
    // toute l'exception. Le piège n'était pas ici : c'est le formulaire qui
    // n'affichait les valeurs courantes qu'en indication grise, si bien qu'une
    // seconde modification les jetait sans qu'on l'ait demandé. Il les
    // pré-remplit désormais, et vider un champ redevient un geste explicite.
    title: texte("title"),
    description: texte("description", 2000),
    startTime: heure("startTime"),
    endTime: heure("endTime"),
    category: isCategoryId(cat) ? cat : null,
    // Rien de coché, ou comme le créneau : le choix du créneau s'applique.
    mentions: memesMentions(choisi, creneau?.mentions) ? null : choisi,
  });
  revalider();
}

/** Rétablit la séance d'origine pour cette date. */
export async function restoreOccurrence(formData: FormData): Promise<void> {
  await requirePermission("emploi-du-temps");

  const slotId = Number(formData.get("slotId"));
  const date = String(formData.get("date") ?? "");
  if (!Number.isInteger(slotId) || !ISO.test(date)) return;

  await effacerException(slotId, date);
  revalider();
}

/** Activité ajoutée pour ce jour-là seulement, sans créneau récurrent derrière. */
export async function addOccurrence(formData: FormData): Promise<void> {
  await requirePermission("emploi-du-temps");

  const date = String(formData.get("date") ?? "");
  const title = String(formData.get("title") ?? "").trim().slice(0, 191);
  const startTime = String(formData.get("startTime") ?? "").trim();
  if (!ISO.test(date)) return;
  // `refuser` lève, puisqu'il redirige — mais il retombe quand la semaine
  // manque, et il ne faut surtout pas continuer avec un titre vide.
  if (!title) return refuser(formData, "titre", `jour=${date}`);
  if (!HEURE.test(startTime)) return refuser(formData, "heure", `jour=${date}`);

  const fin = String(formData.get("endTime") ?? "").trim();
  const cat = String(formData.get("category") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim().slice(0, 2000);

  const [res] = await db.insert(scheduleOverrides).values({
    slotId: null,
    date,
    action: "add",
    title,
    description: description || null,
    startTime,
    endTime: HEURE.test(fin) ? fin : null,
    category: isCategoryId(cat) ? cat : "autre",
    mentions: mentionsDuFormulaire(formData),
  });
  revalider();

  // On sélectionne l'activité qui vient d'être créée : sans cela le formulaire
  // resterait ouvert et vide, sans dire si l'ajout a abouti.
  const semaine = semaineDe(formData);
  if (semaine) redirect(`/admin/emploi-du-temps?semaine=${semaine}&seance=extra-${res.insertId}`);
}

/**
 * Met un créneau récurrent au repos, ou le réveille.
 *
 * Un jour peut n'avoir rien de prévu, et il faut pouvoir le dire — sans quoi un
 * jour vide ne se distingue pas d'un jour qu'on a oublié de remplir. Suspendre
 * plutôt que supprimer préserve tout : les exceptions déjà posées et les
 * comptes rendus déjà écrits restent en base, et réactiver les fait revenir.
 */
export async function basculerCreneau(formData: FormData): Promise<void> {
  await requirePermission("emploi-du-temps");

  const id = Number(formData.get("slotId"));
  if (!Number.isInteger(id)) return;

  await db
    .update(scheduleSlots)
    .set({ isActive: formData.get("actif") === "oui" })
    .where(eq(scheduleSlots.id, id));

  revalider();
}

/**
 * Modifie une activité ponctuelle.
 *
 * Elle n'a pas de créneau récurrent derrière elle : il n'y a donc rien à
 * « remplacer pour cette semaine », on édite la ligne elle-même. C'est la
 * différence avec `replaceOccurrence`, et c'est pourquoi les champs vides y
 * valent « effacer » et non « garder la valeur d'origine » — il n'y a pas
 * d'origine à garder.
 */
export async function updateExtra(formData: FormData): Promise<void> {
  await requirePermission("emploi-du-temps");

  const id = Number(formData.get("overrideId"));
  const title = String(formData.get("title") ?? "").trim().slice(0, 191);
  const startTime = String(formData.get("startTime") ?? "").trim();
  if (!Number.isInteger(id)) return;
  if (!title) return refuser(formData, "titre", `seance=extra-${id}`);
  if (!HEURE.test(startTime)) return refuser(formData, "heure", `seance=extra-${id}`);

  const fin = String(formData.get("endTime") ?? "").trim();
  const cat = String(formData.get("category") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim().slice(0, 2000);

  await db
    .update(scheduleOverrides)
    .set({
      title,
      description: description || null,
      startTime,
      endTime: HEURE.test(fin) ? fin : null,
      category: isCategoryId(cat) ? cat : "autre",
      mentions: mentionsDuFormulaire(formData),
    })
    // `isNull(slotId)` n'est pas décoratif : il empêche qu'un identifiant
    // fabriqué à la main vienne réécrire l'exception d'un créneau récurrent.
    .where(and(eq(scheduleOverrides.id, id), isNull(scheduleOverrides.slotId)));

  revalider();

  // Le panneau reste ouvert sur la séance, mais l'URL repart propre. Sans
  // cette redirection, un `erreur=` posé par un refus précédent survivait à la
  // correction — une Server Action sans redirection re-rend la MÊME URL — et
  // l'écran annonçait « Rien n'a été enregistré » juste au-dessus d'un titre
  // qui venait d'être écrit.
  const semaine = semaineDe(formData);
  if (semaine) redirect(`/admin/emploi-du-temps?semaine=${semaine}&seance=extra-${id}#panneau`);
}

/** Supprime une activité ponctuelle. */
export async function deleteExtra(formData: FormData): Promise<void> {
  await requirePermission("emploi-du-temps");

  const id = Number(formData.get("overrideId"));
  if (!Number.isInteger(id)) return;

  // Des photos tiennent à cette activité : on refuse, sauf confirmation
  // explicite. C'est le seul geste de l'interface qui détruit définitivement
  // l'identité d'une occurrence — `extra-12` ne reviendra jamais, l'auto-
  // increment ne réattribue pas — et les photos partiraient avec.
  //
  // On compte des PHOTOS et non des fiches, parce que c'est ce que compte le
  // panneau pour décider s'il affiche la confirmation. Compter des fiches ici
  // mettait les deux en désaccord dès qu'une ligne restait sans photo : le
  // panneau rendait le bouton ordinaire, l'action le refusait en redirigeant
  // vers le même écran, et l'activité devenait insupprimable sans un mot.
  const photos = await nbPhotosDeLException(id);
  if (photos > 0 && formData.get("confirme") !== "oui") {
    // On renvoie sur la séance elle-même : le panneau y affiche la demande de
    // confirmation, plutôt qu'un refus sec dont on ne saurait que faire.
    const semaine = semaineDe(formData);
    if (semaine) redirect(`/admin/emploi-du-temps?semaine=${semaine}&seance=extra-${id}#panneau`);
    return;
  }
  // Sans condition : une fiche sans photo n'a rien à protéger, et l'appel ne
  // fait rien quand il n'y a rien à effacer.
  await supprimerFichesDeLException(id);

  await db
    .delete(scheduleOverrides)
    .where(and(eq(scheduleOverrides.id, id), isNull(scheduleOverrides.slotId)));
  revalider();

  // La séance sélectionnée n'existe plus : on referme le panneau.
  const semaine = semaineDe(formData);
  if (semaine) redirect(`/admin/emploi-du-temps?semaine=${semaine}`);
}
