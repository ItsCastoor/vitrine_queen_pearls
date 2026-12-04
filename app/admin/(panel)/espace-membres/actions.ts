"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/permissions";
import { estIdDiscord } from "@/lib/discord/ids";
import {
  accepterProposition,
  refuserProposition,
  supprimerInfosOrphelines,
  supprimerPropositionOrpheline,
} from "@/lib/membre/queries";
import { MOTIF_REFUS_MAX, normaliserTexte } from "@/lib/membre/regles";

/**
 * Modération des descriptions proposées par les membres.
 *
 * Gardée par le module « staff » — celui des fiches de « Équipe & membres », dont la
 * description est un champ — et revérifiée dans CHAQUE action : une Server Action
 * se joint par un POST direct, sans passer par la page.
 *
 * Une proposition se désigne par son identifiant, qui CHANGE à chaque nouvelle
 * proposition du membre : on n'accepte jamais un texte qu'on n'a pas lu.
 */

function idDe(brut: FormDataEntryValue | null): number | null {
  const n = Number(brut);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export async function accepter(formData: FormData): Promise<void> {
  await requirePermission("staff");
  const id = idDe(formData.get("id"));
  const issue = id ? await accepterProposition(id) : ({ ok: false, raison: "perimee" } as const);
  if (issue.ok) {
    revalidatePath("/equipe");
    revalidatePath(`/equipe/${issue.ficheId}`);
  }
  redirect(`/admin/espace-membres?${issue.ok ? "ok=acceptee" : `erreur=${issue.raison}`}`);
}

export async function refuser(formData: FormData): Promise<void> {
  await requirePermission("staff");
  const id = idDe(formData.get("id"));
  const motif = normaliserTexte(formData.get("motif")).replace(/\s*\n\s*/g, " ").slice(0, MOTIF_REFUS_MAX);
  const issue = id ? await refuserProposition(id, motif || null) : ({ ok: false, raison: "perimee" } as const);
  redirect(`/admin/espace-membres?${issue.ok ? "ok=refusee" : `erreur=${issue.raison}`}`);
}

/** Le texte d'un compte qui n'est plus relié à sa fiche : personne ne lirait un refus. */
export async function supprimerProposition(formData: FormData): Promise<void> {
  await requirePermission("staff");
  const id = idDe(formData.get("id"));
  const fait = id ? await supprimerPropositionOrpheline(id) : false;
  redirect(`/admin/espace-membres?${fait ? "ok=supprimee" : "erreur=perimee"}`);
}

export async function supprimerInfos(formData: FormData): Promise<void> {
  await requirePermission("staff");
  const ficheId = idDe(formData.get("fiche"));
  const auteur = formData.get("auteur");
  const n = ficheId && estIdDiscord(auteur) ? await supprimerInfosOrphelines(ficheId, auteur) : 0;
  redirect(`/admin/espace-membres?vue=infos&${n > 0 ? "ok=infos-supprimees" : "erreur=perimee"}`);
}
