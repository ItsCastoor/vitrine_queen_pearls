import "server-only";
import { sql, asc } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { getResource, type FieldDef } from "@/lib/admin/registry";
import {
  guestbookEntries,
  recruitmentApplications,
  partnershipApplications,
  partners,
} from "@/lib/db/schema";

export type NavBadges = Record<string, number>;

export async function getNavBadges(): Promise<NavBadges> {
  const badges: NavBadges = {};
  try {
    const [recrutement] = await db
      .select({ c: sql<number>`count(*)` })
      .from(recruitmentApplications)
      .where(sql`${recruitmentApplications.status} = 'new'`);
    badges.recrutement = Number(recrutement?.c ?? 0);
  } catch {
    badges.recrutement = 0;
  }
  try {
    const [guestbook] = await db
      .select({ c: sql<number>`count(*)` })
      .from(guestbookEntries)
      .where(sql`${guestbookEntries.status} = 'pending'`);
    badges["livre-or"] = Number(guestbook?.c ?? 0);
  } catch {
    badges["livre-or"] = 0;
  }
  try {
    const [partenariat] = await db
      .select({ c: sql<number>`count(*)` })
      .from(partnershipApplications)
      .where(sql`${partnershipApplications.status} = 'new'`);
    badges.partenaires = Number(partenariat?.c ?? 0);
  } catch {
    badges.partenaires = 0;
  }
  return badges;
}

type Row = Record<string, unknown>;

export async function listRows(resourceKey: string): Promise<Row[]> {
  const resource = getResource(resourceKey);
  if (!resource) return [];
  try {
    const rows = await db
      .select()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .from(resource.table as any)
      .orderBy(sql`id desc`);
    return rows as Row[];
  } catch {
    return [];
  }
}

export async function getRow(
  resourceKey: string,
  id: number,
): Promise<Row | null> {
  const resource = getResource(resourceKey);
  if (!resource) return null;
  try {
    const rows = await db
      .select()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .from(resource.table as any)
      .where(sql`id = ${id}`)
      .limit(1);
    return (rows[0] as Row) ?? null;
  } catch {
    return null;
  }
}

export async function countRows(resourceKey: string): Promise<number> {
  const resource = getResource(resourceKey);
  if (!resource) return 0;
  try {
    const rows = await db
      .select({ c: sql<number>`count(*)` })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .from(resource.table as any);
    return Number(rows[0]?.c ?? 0);
  } catch {
    return 0;
  }
}

/**
 * Remplit les options des champs `dynamicOptions: "partners"` depuis la base.
 * Renvoie une nouvelle liste de champs prête à passer au formulaire.
 */
export async function resolveDynamicFields(
  fields: FieldDef[],
): Promise<FieldDef[]> {
  const needsPartners = fields.some((f) => f.dynamicOptions === "partners");
  if (!needsPartners) return fields;

  let partnerOptions: { value: string; label: string }[] = [];
  try {
    const rows = await db
      .select({ id: partners.id, name: partners.name })
      .from(partners)
      .orderBy(asc(partners.sortOrder));
    partnerOptions = [
      { value: "", label: "— Choisir un partenaire —" },
      ...rows.map((r) => ({ value: String(r.id), label: r.name })),
    ];
  } catch {
    partnerOptions = [{ value: "", label: "— Choisir un partenaire —" }];
  }

  return fields.map((f) =>
    f.dynamicOptions === "partners" ? { ...f, options: partnerOptions } : f,
  );
}
