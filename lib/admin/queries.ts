import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { getResource, type FieldDef } from "@/lib/admin/registry";
import { triOrdonne } from "@/lib/admin/ordre";
import { comptesConnus } from "@/lib/membre/fiches";
import {
  LIBELLE_TOUT_LE_MONDE,
  TOUT_LE_MONDE,
  libelleDestinataires,
  libelleRoleRetire,
  rolesRetires,
} from "@/lib/schedule/mentions";
import { destinatairesParDefaut, rolesMentionnables } from "@/lib/schedule/mentions-env";
import { nombrePropositionsEnAttente } from "@/lib/membre/queries";
import {
  guestbookEntries,
  recruitmentApplications,
  partnershipApplications,
  partners,
  staff,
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
  try {
    // Sur « Équipe » : l'espace membre en est un onglet.
    badges.staff = await nombrePropositionsEnAttente();
  } catch {
    // Table absente (script pas encore lancé) : pas de pastille, et pas de panne.
    badges.staff = 0;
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
      // Une liste réordonnable s'affiche dans l'ordre du SITE : c'est cet ordre-là
      // qu'on glisse.
      .orderBy(
        ...(resource.ordre
          ? triOrdonne(resource.table, resource.ordre.departage)
          : [resource.orderBy ? sql.raw(resource.orderBy) : sql`id desc`]),
      );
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
 * Remplit les options des champs `dynamicOptions` depuis la base (et Discord).
 * Renvoie une nouvelle liste de champs prête à passer au formulaire.
 *
 * `valeurs` est la ligne en cours d'édition, quand il y en a une : la valeur
 * DÉJÀ enregistrée est toujours ajoutée aux options. Sans elle, une liste
 * incomplète — Discord muet, compte parti du serveur — n'aurait pas d'option
 * correspondante, le navigateur afficherait la première, et enregistrer sans
 * toucher à ce champ aurait délié la fiche en silence.
 */
export async function resolveDynamicFields(
  fields: FieldDef[],
  valeurs?: Record<string, unknown>,
): Promise<FieldDef[]> {
  if (!fields.some((f) => f.dynamicOptions)) return fields;

  let partnerOptions: { value: string; label: string }[] = [];
  if (fields.some((f) => f.dynamicOptions === "partners")) {
    partnerOptions = [{ value: "", label: "— Choisir un partenaire —" }];
    try {
      const rows = await db
        .select({ id: partners.id, name: partners.name })
        .from(partners)
        .orderBy(...triOrdonne(partners));
      partnerOptions.push(...rows.map((r) => ({ value: String(r.id), label: r.name })));
    } catch {
      // Liste vide : le champ reste affichable, l'option ci-dessous garde la valeur.
    }
  }

  let comptesOptions: { value: string; label: string }[] = [];
  let avertissementComptes: string | null = null;
  if (fields.some((f) => f.dynamicOptions === "comptes-discord")) {
    comptesOptions = [{ value: "", label: "— Aucun compte lié —" }];
    try {
      const [{ comptes, avertissement }, fichesLiees] = await Promise.all([
        comptesConnus(),
        db.select({ id: staff.id, nom: staff.name, compte: staff.discordUserId }).from(staff),
      ]);
      avertissementComptes = avertissement;
      // Un compte n'appartient qu'à une fiche (index unique) : proposer ceux que
      // d'autres fiches portent déjà menait droit à un refus, après la saisie.
      const ailleurs = new Map(
        fichesLiees
          .filter((f) => f.compte && String(f.id) !== String(valeurs?.id ?? ""))
          .map((f) => [f.compte!, f.nom]),
      );
      comptesOptions.push(
        ...comptes
          .filter((c) => !ailleurs.has(c.id))
          .map((c) => ({
            value: c.id,
            label: `${c.pseudo}${c.username ? ` (@${c.username})` : ""}${c.surLeServeur === false ? " · parti du serveur" : ""}`,
          })),
      );
    } catch {
      avertissementComptes = "La liste des comptes Discord n'a pas pu être lue : le compte déjà lié est conservé.";
    }
  }

  return fields.map((f) => {
    if (!f.dynamicOptions) return f;
    if (f.dynamicOptions === "roles-mentionnables") {
      const roles = rolesMentionnables();
      // Un rôle enregistré mais retiré de la liste reste proposé, coché : le cacher ferait
      // enregistrer « rien de coché » au premier enregistrement venu, donc retomber sur le
      // réglage du site (@everyone par défaut) pour un cours qui ne prévenait personne.
      const retires = rolesRetires(valeurs?.[f.name] as string | null | undefined, roles);
      return {
        ...f,
        options: [
          { value: TOUT_LE_MONDE, label: LIBELLE_TOUT_LE_MONDE },
          ...roles.map((r) => ({ value: r.id, label: r.nom })),
          ...retires.map((id) => ({ value: id, label: libelleRoleRetire(id) })),
        ],
        help: [
          f.help,
          `Rien de coché : le réglage du site, c'est-à-dire ${libelleDestinataires(destinatairesParDefaut(), roles)}.`,
          roles.length === 0
            ? "Aucun rôle n'est proposé : la liste se règle dans DISCORD_ROLES_MENTIONNABLES, côté serveur."
            : null,
        ]
          .filter(Boolean)
          .join(" "),
      };
    }
    const options = f.dynamicOptions === "partners" ? [...partnerOptions] : [...comptesOptions];
    const actuel = valeurs?.[f.name];
    if (actuel != null && actuel !== "" && !options.some((o) => o.value === String(actuel))) {
      options.push({ value: String(actuel), label: `${actuel} (introuvable aujourd'hui)` });
    }
    const help =
      f.dynamicOptions === "comptes-discord" && avertissementComptes
        ? `${f.help ?? ""} ${avertissementComptes}`.trim()
        : f.help;
    return { ...f, options, help };
  });
}
