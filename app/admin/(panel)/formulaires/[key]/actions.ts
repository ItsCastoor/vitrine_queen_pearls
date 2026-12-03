"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { describeIssue } from "@/lib/forms/problems";
import { getFormMeta, missingLockedQuestions, type FormMeta } from "@/lib/forms/registry";
import { isMissingFormsTable, resetForm, saveForm } from "@/lib/forms/store";
import { definitionSchema } from "@/lib/forms/types";

export type FormActionResult = { ok: true } | { ok: false; error: string };

const TABLE_MISSING =
  "La table « form_definitions » n'existe pas encore sur ce serveur. Lancez « npm run db:setup-forms » (voir le README), puis réessayez.";

/** Le formulaire existe-t-il, et l'admin connecté a-t-il le droit de le modifier ? (à refaire dans chaque action) */
async function authorize(key: string): Promise<{ meta: FormMeta } | { error: string }> {
  await requireAdmin();
  const meta = getFormMeta(key);
  if (!meta) return { error: "Formulaire inconnu." };
  if (!(await hasPermission(meta.permission))) {
    return { error: "Vous n'avez pas accès à ce formulaire." };
  }
  return { meta };
}

function refresh(meta: FormMeta) {
  revalidatePath("/admin/formulaires");
  revalidatePath(`/admin/formulaires/${meta.key}`);
  revalidatePath(meta.permission === "partenaires" ? "/admin/partenaires" : "/admin/recrutement");
  revalidatePath(meta.publicPath);
}

/** Enregistre le formulaire modifié : il remplace immédiatement celui du site. */
export async function saveFormAction(key: string, input: unknown): Promise<FormActionResult> {
  const auth = await authorize(key);
  if ("error" in auth) return { ok: false, error: auth.error };
  const { meta } = auth;

  // Le navigateur ne fait pas foi : le formulaire est revalidé en entier.
  const parsed = definitionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: describeIssue(parsed.error.issues[0]) };
  }

  const missing = missingLockedQuestions(meta.key, parsed.data);
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Ces questions sont reliées à la fiche de candidature et doivent rester (leur texte reste modifiable) : ${missing
        .map((m) => `« ${m.split("\n")[0]} »`)
        .join(", ")}.`,
    };
  }

  try {
    await saveForm(meta.key, parsed.data);
  } catch (e) {
    if (isMissingFormsTable(e)) return { ok: false, error: TABLE_MISSING };
    console.error("[forms] Enregistrement impossible", e);
    return { ok: false, error: "Impossible d'enregistrer le formulaire pour le moment." };
  }

  refresh(meta);
  return { ok: true };
}

/** Revient à la version d'origine. Les candidatures déjà reçues ne sont pas touchées. */
export async function resetFormAction(key: string): Promise<FormActionResult> {
  const auth = await authorize(key);
  if ("error" in auth) return { ok: false, error: auth.error };

  try {
    await resetForm(auth.meta.key);
  } catch (e) {
    if (isMissingFormsTable(e)) return { ok: false, error: TABLE_MISSING };
    console.error("[forms] Réinitialisation impossible", e);
    return { ok: false, error: "Impossible de rétablir la version d'origine pour le moment." };
  }

  refresh(auth.meta);
  return { ok: true };
}
