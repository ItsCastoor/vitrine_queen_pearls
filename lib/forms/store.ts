import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { formDefinitions } from "@/lib/db/schema";
import { FORM_KEYS, FORM_REGISTRY, type FormKey } from "./registry";
import { parseDefinition, type FormDefinition } from "./types";

export type FormSource = "database" | "default";

export interface LoadedForm {
  definition: FormDefinition;
  /** `database` : modifié depuis l'admin. `default` : version d'origine du code. */
  source: FormSource;
  updatedAt: Date | null;
}

function originalOf(key: FormKey): LoadedForm {
  return { definition: structuredClone(FORM_REGISTRY[key].defaults), source: "default", updatedAt: null };
}

function fromRow(key: FormKey, row: { definition: string; updatedAt: Date } | undefined): LoadedForm {
  if (!row) return originalOf(key);
  const definition = parseDefinition(row.definition);
  if (!definition) {
    console.error(`[forms] Définition illisible pour « ${key} » : version d'origine utilisée.`);
    return originalOf(key);
  }
  return { definition, source: "database", updatedAt: row.updatedAt };
}

/**
 * Le formulaire à afficher. Jamais d'exception : table absente (le script
 * `db:setup-forms` n'a pas encore tourné), base injoignable ou document illisible
 * donnent la version d'origine, le site reste utilisable.
 */
export async function loadForm(key: FormKey): Promise<LoadedForm> {
  try {
    const [row] = await db
      .select()
      .from(formDefinitions)
      .where(eq(formDefinitions.formKey, key))
      .limit(1);
    return fromRow(key, row);
  } catch {
    return originalOf(key);
  }
}

export async function getFormDefinition(key: FormKey): Promise<FormDefinition> {
  return (await loadForm(key)).definition;
}

/** Tous les formulaires en une seule requête (pages admin qui relisent des candidatures de plusieurs formulaires). */
export async function loadAllForms(): Promise<Record<FormKey, LoadedForm>> {
  let rows: { formKey: string; definition: string; updatedAt: Date }[] = [];
  try {
    rows = await db.select().from(formDefinitions);
  } catch {
    // Repli sur les versions d'origine.
  }
  const byKey = new Map(rows.map((r) => [r.formKey, r]));
  return Object.fromEntries(FORM_KEYS.map((key) => [key, fromRow(key, byKey.get(key))])) as Record<
    FormKey,
    LoadedForm
  >;
}

export async function saveForm(key: FormKey, definition: FormDefinition): Promise<void> {
  const json = JSON.stringify(definition);
  await db
    .insert(formDefinitions)
    .values({ formKey: key, definition: json })
    .onDuplicateKeyUpdate({ set: { definition: json } });
}

/** Revient à la version d'origine du code. Les candidatures déjà reçues ne sont pas touchées. */
export async function resetForm(key: FormKey): Promise<void> {
  await db.delete(formDefinitions).where(eq(formDefinitions.formKey, key));
}

/** La table `form_definitions` existe-t-elle ? (sinon `npm run db:setup-forms` n'a pas encore tourné) */
export async function formsTableReady(): Promise<boolean> {
  try {
    await db.select({ formKey: formDefinitions.formKey }).from(formDefinitions).limit(1);
    return true;
  } catch {
    return false;
  }
}

/** L'erreur dit-elle que la table `form_definitions` n'existe pas encore ? */
export function isMissingFormsTable(error: unknown): boolean {
  const texts: string[] = [];
  let current: unknown = error;
  for (let i = 0; i < 4 && current; i++) {
    if (current instanceof Error) texts.push(current.message);
    current = (current as { cause?: unknown }).cause;
  }
  const all = texts.join(" ");
  return /form_definitions/.test(all) && /doesn't exist|ER_NO_SUCH_TABLE/i.test(all);
}
