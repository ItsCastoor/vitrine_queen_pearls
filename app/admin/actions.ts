"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { admins, siteSettings, staff } from "@/lib/db/schema";
import { getResource, type FieldDef } from "@/lib/admin/registry";
import { requireAdmin } from "@/lib/auth/session";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { slugify } from "@/lib/slug";
import { ficheDe, supprimerFiche } from "@/lib/schedule/reports";
import { estIdDiscord } from "@/lib/discord/ids";
import { aujourdHuiIci, estDateISO } from "@/lib/dates";
import { appliquerSuiviDeLaFiche } from "@/lib/admin/suivi-fiche";
import { avecReprise } from "@/lib/membre/reprise";
import { requirePermission, type ModuleKey } from "@/lib/auth/permissions";
import { recalerPresencesEvenement } from "@/lib/presences/queries";
import { jourDeLEvenement } from "@/lib/schedule/core";
import { enregistrerOrdre, prochainRang, ressourceOrdonnable, type ResultatOrdre } from "@/lib/admin/ordre";
import { enregistrerMentions } from "@/lib/schedule/mentions";
import { rolesMentionnables } from "@/lib/schedule/mentions-env";
import { appliquerFigure } from "@/lib/dictionnaire/core";
import { appliquerRoleDeNiveau, resynchroniserFiches, retirerRolesDe } from "@/lib/discord/niveaux-env";
import { niveauASynchroniser, pireEtat, type EtatRoles } from "@/lib/discord/niveaux";

function coerceField(field: FieldDef, formData: FormData): unknown {
  const raw = formData.get(field.name);

  switch (field.type) {
    case "boolean":
      return raw === "on" || raw === "true" || raw === "1";
    case "number": {
      if (raw == null || raw === "") return 0;
      const n = Number(raw);
      return Number.isNaN(n) ? 0 : n;
    }
    // Un jour reste une CHAÎNE « YYYY-MM-DD » : les colonnes `date` sont en
    // `mode: "string"` (AGENTS.md). Converti en `Date`, il passait par le fuseau du
    // serveur et pouvait glisser d'un jour. Une valeur qui n'est pas un jour réel
    // est REFUSÉE, pas effacée en silence : un formulaire se rejoue à la main.
    case "date": {
      if (raw == null || raw === "") return null;
      if (!estDateISO(raw)) throw new Error(`Date illisible pour « ${field.label} ».`);
      return raw;
    }
    // Les cases « qui prévenir » : seuls passent « tout le serveur » et les rôles de la
    // liste du serveur. Rien de coché vaut null, c'est-à-dire « ne rien dire ».
    case "mentions":
      return enregistrerMentions(formData.getAll(field.name).map(String), rolesMentionnables());
    case "datetime": {
      if (!raw) return null;
      const d = new Date(String(raw));
      return Number.isNaN(d.getTime()) ? null : d;
    }
    default: {
      const v = raw == null ? "" : String(raw);
      return v === "" ? null : v;
    }
  }
}

function buildValues(
  fields: FieldDef[],
  formData: FormData,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.virtual) continue;
    values[field.name] = coerceField(field, formData);
  }
  return values;
}

export async function saveResource(
  resourceKey: string,
  idRaw: string | null,
  formData: FormData,
): Promise<void> {
  await requireAdmin();
  const resource = getResource(resourceKey);
  if (!resource) throw new Error("Ressource inconnue.");
  // La page du formulaire est gardée par le module ; l'action doit l'être aussi :
  // une Server Action se joint par un POST direct, ses arguments liés compris.
  await requirePermission(resourceKey as ModuleKey);

  const values = buildValues(resource.fields, formData);

  // Le compte Discord que la fiche portait AVANT : il perd ses rôles de niveau si le lien change.
  let ancienCompte: string | null = null;
  // Fiche modifiée mais introuvable (supprimée entre-temps) : la mise à jour ne touchera rien,
  // et le bot ne doit pas poser un rôle à un compte qui n'a plus de fiche.
  let ficheDisparue = false;
  if (resourceKey === "staff") {
    let etaitActive: boolean | null = null;
    if (idRaw !== null) {
      const [enBase] = await db
        .select({ active: staff.isActive, compte: staff.discordUserId })
        .from(staff)
        .where(eq(staff.id, Number(idRaw)))
        .limit(1);
      etaitActive = enBase ? enBase.active : true;
      ancienCompte = enBase?.compte ?? null;
      ficheDisparue = !enBase;
    }
    appliquerSuiviDeLaFiche(values, etaitActive, aujourdHuiIci());
  }

  // Une figure sans niveau ou avec un lien de vidéo illisible est refusée, en le disant.
  if (resourceKey === "dictionnaire") appliquerFigure(values);

  // Champs obligatoires (hors cases à cocher) : refus clair plutôt qu'une erreur de la base.
  for (const field of resource.fields) {
    if (!field.required || field.virtual || field.type === "boolean") continue;
    const v = values[field.name];
    if (v == null || v === "") {
      throw new Error(`Champ obligatoire manquant : ${field.label}.`);
    }
  }

  // Un compte Discord ne désigne qu'une fiche (index unique en base). Vérifié ici
  // pour dire LAQUELLE le porte déjà : sans cela l'insertion échouait sur une erreur
  // de contrainte, que personne ne peut relier à un pseudo.
  if ("discordUserId" in values) {
    const compte = values.discordUserId;
    if (compte != null && compte !== "") {
      if (!estIdDiscord(String(compte))) {
        throw new Error("Compte Discord refusé : un identifiant Discord est fait de 17 à 20 chiffres.");
      }
      const [prise] = await db
        .select({ id: staff.id, nom: staff.name })
        .from(staff)
        .where(and(eq(staff.discordUserId, String(compte)), idRaw ? ne(staff.id, Number(idRaw)) : undefined))
        .limit(1);
      if (prise) {
        throw new Error(
          `Ce compte Discord est déjà lié à la fiche « ${prise.nom} ». Retirez-le d'abord de cette fiche.`,
        );
      }
    }
  }

  // Logique spéciale pour galerie-items : categoryId string → number|null
  if (resourceKey === "galerie-items" && "categoryId" in values) {
    const catId = values.categoryId;
    if (catId === "" || catId == null) {
      values.categoryId = null;
    } else {
      const parsed = Number(catId);
      values.categoryId = Number.isNaN(parsed) ? null : parsed;
    }
  }

  // Lien optionnel vers un partenariat : partnerId string → number|null.
  // Si le champ est masqué (coche décochée), il est absent → null.
  if ("partnerId" in values) {
    const pid = values.partnerId;
    if (pid === "" || pid == null) {
      values.partnerId = null;
    } else {
      const parsed = Number(pid);
      values.partnerId = Number.isNaN(parsed) ? null : parsed;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const table = resource.table as any;

  // Slug généré automatiquement à partir du champ source (titre, nom…).
  if (resource.slugFrom) {
    const source = String(formData.get(resource.slugFrom) ?? "").trim();
    const base = slugify(source) || "element";
    const rows: { id: number; slug: string | null }[] = await db
      .select({ id: table.id, slug: table.slug })
      .from(table);
    const taken = new Set(
      rows
        .filter((r) => String(r.id) !== String(idRaw))
        .map((r) => r.slug)
        .filter((s): s is string => !!s),
    );
    let candidate = base;
    let i = 2;
    while (taken.has(candidate)) {
      candidate = `${base}-${i++}`;
    }
    values.slug = candidate;
  }

  if (idRaw) {
    const id = Number(idRaw);
    await db.update(table).set(values).where(sql`id = ${id}`);
    // Un événement déplacé emporte ses présences dans sa nouvelle semaine : elles se
    // lisent par jour, et seraient restées dans l'ancienne (« hors programme »).
    if (resourceKey === "evenements" && values.startsAt instanceof Date) {
      await recalerPresencesEvenement(id, jourDeLEvenement(values.startsAt));
    }
  } else {
    // Une ligne créée arrive en fin de liste. Au rang 0 par défaut, elle
    // passerait devant toutes celles qu'on vient d'ordonner.
    if (resource.ordre) values.sortOrder = await prochainRang(resource.table);
    await db.insert(table).values(values);
  }

  if (resourceKey === "dictionnaire") revalidatePath("/dictionnaire");

  // Le rôle Discord suit le niveau de la fiche — APRÈS l'enregistrement, et sans jamais le défaire :
  // la fiche est écrite, un échec de Discord se dit (`?roles=<code>`) mais ne la retire pas.
  //
  // Toute fiche active, reliée et classée est resynchronisée À CHAQUE enregistrement, pas seulement
  // quand le niveau change : c'est ce qui rend vrai « enregistrer de nouveau réessaie » après un
  // échec (poser un rôle déjà porté, en retirer un absent : Discord répond 204 dans les deux cas).
  // Sans réglage des rôles, la synchronisation rend `ignore` sans aucun appel réseau.
  let avertissement = "";
  if (resourceKey === "staff" && !ficheDisparue) {
    const compte = typeof values.discordUserId === "string" ? values.discordUserId : null;
    const niveau = niveauASynchroniser({ niveau: values.niveau as string | null, active: values.isActive === true, discordUserId: compte });
    const etats: EtatRoles[] = [];
    // Le lien a changé ou a été retiré : l'ancien compte perd ses rôles de niveau (une fiche reliée
    // par erreur au compte de quelqu'un d'autre lui laisserait sinon son rôle indéfiniment).
    if (ancienCompte && ancienCompte !== compte) etats.push((await retirerRolesDe(ancienCompte)).etat);
    if (niveau) etats.push((await appliquerRoleDeNiveau(compte, niveau)).etat);
    const pire = pireEtat(etats);
    if (pire !== "ok" && pire !== "ignore") avertissement = `?roles=${pire}`;
  }

  revalidatePath(`/admin/${resourceKey}`);
  redirect(`/admin/${resourceKey}${avertissement}`);
}

/**
 * « Resynchroniser les rôles » : remet les rôles Discord de toutes les fiches actives, reliées et
 * classées d'accord avec leur niveau. Sert après avoir réglé `DISCORD_ROLES_NIVEAUX` ou corrigé
 * les permissions du bot, quand des fiches ont été classées avant.
 *
 * Gardée par le module « staff » (c'est un geste sur les fiches) : une Server Action se joint par
 * un POST direct. Le résultat repart dans l'URL, en nombres seulement.
 */
export async function resynchroniserRoles(): Promise<void> {
  await requireAdmin();
  await requirePermission("staff");

  let lot;
  try {
    lot = await db
      .select({ niveau: staff.niveau, active: staff.isActive, discordUserId: staff.discordUserId })
      .from(staff);
  } catch (err) {
    console.error("[niveaux] resynchronisation : fiches illisibles", err);
    redirect("/admin/staff?roles=echec");
  }

  const bilan = await resynchroniserFiches(lot);
  revalidatePath("/admin/staff");
  const pire = bilan.etat !== "ok" && bilan.etat !== "ignore" ? `&roles=${bilan.etat}` : "";
  redirect(`/admin/staff?sync=${bilan.traitees}-${bilan.echecs}${pire}`);
}

/**
 * Enregistre l'ordre d'une liste après un glisser-déposer.
 *
 * Rend un résultat au lieu de rediriger : le composant l'appelle en arrière-plan,
 * a déjà affiché le nouvel ordre, et doit pouvoir le reprendre en disant pourquoi.
 * Comme toute Server Action, elle se joint par un POST direct : session ET
 * permission du module sont revérifiées ici.
 */
export async function reordonner(resourceKey: string, ids: number[]): Promise<ResultatOrdre> {
  await requireAdmin();
  if (!ressourceOrdonnable(resourceKey)) {
    return { ok: false, erreur: "Cette liste ne se réordonne pas." };
  }
  await requirePermission(resourceKey as ModuleKey);

  try {
    const resultat = await enregistrerOrdre(resourceKey, ids);
    // L'ordre se lit sur le site public (page Équipe, espace membre, rappels).
    if (resultat.ok) revalidatePath("/", "layout");
    return resultat;
  } catch (err) {
    console.error("[ordre] enregistrement impossible", resourceKey, err);
    return { ok: false, erreur: "La base n'a pas répondu : l'ordre n'a pas été enregistré." };
  }
}

export async function deleteResource(
  resourceKey: string,
  idRaw: string,
): Promise<void> {
  await requireAdmin();
  const resource = getResource(resourceKey);
  if (!resource) throw new Error("Ressource inconnue.");
  await requirePermission(resourceKey as ModuleKey);

  const id = Number(idRaw);
  // Rejouée sur interblocage : supprimer une fiche descend en cascade dans les tables
  // de l'espace membre, que la modération verrouille dans l'autre sens.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await avecReprise(() => db.delete(resource.table as any).where(sql`id = ${id}`));

  // Un événement peut porter des photos de séance (clé `event-<id>`). Supprimé, il ne
  // sera plus jamais produit par `resolveWeek` : la fiche deviendrait invisible tout en
  // restant en base, et InnoDB (avant MySQL 8.0) pourrait réattribuer l'identifiant à
  // un futur événement. On l'emporte avec lui.
  if (resourceKey === "evenements") {
    const fiche = await ficheDe(`event-${id}`);
    if (fiche) await supprimerFiche(fiche.id);
  }

  revalidatePath(`/admin/${resourceKey}`);
  redirect(`/admin/${resourceKey}`);
}

export async function saveSettings(formData: FormData): Promise<void> {
  await requireAdmin();
  for (const [key, value] of formData.entries()) {
    if (typeof value !== "string") continue;
    await db
      .insert(siteSettings)
      .values({ key, value })
      .onDuplicateKeyUpdate({ set: { value } });
  }
  revalidatePath("/admin/parametres");
  redirect("/admin/parametres?saved=1");
}

export type PasswordState = { ok: boolean; error?: string };

export async function changePassword(
  _prev: PasswordState,
  formData: FormData,
): Promise<PasswordState> {
  const session = await requireAdmin();

  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (next.length < 8) {
    return { ok: false, error: "Le nouveau mot de passe doit faire au moins 8 caractères." };
  }
  if (next !== confirm) {
    return { ok: false, error: "La confirmation ne correspond pas." };
  }

  const [admin] = await db
    .select()
    .from(admins)
    .where(eq(admins.id, session.adminId!))
    .limit(1);

  if (!admin || !(await verifyPassword(current, admin.passwordHash))) {
    return { ok: false, error: "Mot de passe actuel incorrect." };
  }

  const hash = await hashPassword(next);
  await db.update(admins).set({ passwordHash: hash }).where(eq(admins.id, admin.id));

  return { ok: true };
}
