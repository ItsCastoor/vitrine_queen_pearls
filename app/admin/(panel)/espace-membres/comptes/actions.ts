"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/permissions";
import { ecrireLiens, fiches } from "@/lib/membre/fiches";
import { lireFormulaireLiens, liensAEcrire } from "@/lib/membre/rapprochement";
import { appliquerRoleDeNiveau, retirerRolesDe } from "@/lib/discord/niveaux-env";
import { niveauASynchroniser, pireEtat, type EtatRoles } from "@/lib/discord/niveaux";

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
  const avantLiens = await fiches();
  const resultat = liensAEcrire(avantLiens, soumis, avant);
  if (!resultat.ok) {
    redirect(`${PAGE}?erreur=${resultat.motif}&fiches=${resultat.ficheIds.join(",")}`);
  }

  try {
    await ecrireLiens(resultat.changements);
  } catch (err) {
    console.error("[fiches] liens non enregistrés", err);
    redirect(`${PAGE}?erreur=base`);
  }

  // Les rôles Discord de niveau suivent les liens, APRÈS l'écriture et sans jamais la défaire :
  // l'ancien compte d'une fiche perd ses rôles, le nouveau reçoit celui du niveau de la fiche.
  // Les retraits d'abord : dans un échange de comptes entre deux fiches, chacun perd puis
  // retrouve le rôle de SA fiche, jamais l'inverse. Un échec se dit (`?roles=`), il ne défait rien.
  const etats: EtatRoles[] = [];
  const ficheDe = new Map(avantLiens.map((f) => [f.id, f]));
  for (const c of resultat.changements) {
    const ancien = ficheDe.get(c.ficheId)?.discordUserId;
    if (ancien && ancien !== c.discordUserId) etats.push((await retirerRolesDe(ancien)).etat);
  }
  for (const c of resultat.changements) {
    const f = ficheDe.get(c.ficheId);
    const niveau = f ? niveauASynchroniser({ niveau: f.niveau, active: f.active, discordUserId: c.discordUserId }) : null;
    if (niveau) etats.push((await appliquerRoleDeNiveau(c.discordUserId, niveau)).etat);
  }
  const pire = pireEtat(etats);
  const avertissement = pire !== "ok" && pire !== "ignore" ? `&roles=${pire}` : "";

  // Le lien rattache les présences à la fiche, et ouvre (ou ferme) l'espace membre.
  revalidatePath("/admin/presences");
  revalidatePath("/admin/staff");
  revalidatePath(PAGE);
  redirect(`${PAGE}?enregistre=${resultat.changements.length}${avertissement}`);
}
