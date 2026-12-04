"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/permissions";
import { ecrireLiens, fiches } from "@/lib/membre/fiches";
import { lireFormulaireLiens, liensAEcrire } from "@/lib/membre/rapprochement";

const PAGE = "/admin/espace-membres/comptes";

/**
 * Enregistre le compte Discord de chaque fiche.
 *
 * Gardée par le module « staff », comme la page (un onglet de « Équipe & membres ») :
 * on écrit sur les fiches de l'équipe — le formulaire d'une fiche le permet déjà,
 * une à la fois. Revérifiée ici : une Server Action se joint par un POST direct.
 *
 * Le refus repart dans l'URL, comme ailleurs dans l'admin : une action qui refuse
 * en silence se lit comme une panne.
 */
export async function lierFiches(formData: FormData): Promise<void> {
  await requirePermission("staff");

  const { soumis, avant } = lireFormulaireLiens(formData.entries());

  // L'URL ne porte qu'un code et des numéros de fiche : la page rédige le
  // message. Un texte libre dans l'URL laisserait fabriquer un lien qui affiche
  // n'importe quoi dans l'admin.
  const resultat = liensAEcrire(await fiches(), soumis, avant);
  if (!resultat.ok) {
    redirect(`${PAGE}?erreur=${resultat.motif}&fiches=${resultat.ficheIds.join(",")}`);
  }

  try {
    await ecrireLiens(resultat.changements);
  } catch (err) {
    console.error("[fiches] liens non enregistrés", err);
    redirect(`${PAGE}?erreur=base`);
  }

  // Le lien rattache les présences à la fiche, et ouvre (ou ferme) l'espace membre.
  revalidatePath("/admin/presences");
  revalidatePath("/admin/staff");
  revalidatePath(PAGE);
  redirect(`${PAGE}?enregistre=${resultat.changements.length}`);
}
