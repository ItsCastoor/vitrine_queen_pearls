import "server-only";
import { and, asc, desc, eq, gte, lt, or } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { triOrdonne } from "@/lib/admin/ordre";
import {
  posts,
  events,
  staff,
  galleryCategories,
  galleryItems,
  outfits,
  partners,
  faqEntries,
  hallOfFame,
  guestbookEntries,
  siteSettings,
} from "@/lib/db/schema";

const FENETRE_JOURNAL_MS = 60_000;
const ENTREES_JOURNAL_MAX = 100;
const dernierJournal = new Map<string, number>();

/**
 * Trace une lecture tolérante qui a échoué, sur UNE ligne : étiquette, code et
 * message tronqué. Le repli vide reste inchangé ; sans cette ligne, un `DB_PORT`
 * oublié donnait un site public vide que rien ne signalait.
 *
 * Drizzle enveloppe l'erreur du pilote : son message à lui contient la requête
 * SQL complète et ses paramètres, qui peuvent être des données personnelles. On
 * descend donc à la cause, et on ne journalise jamais ce texte-là.
 *
 * Une même ligne n'est écrite qu'une fois par minute : une page publique lit
 * plusieurs fois par rendu, et une base coupée produirait des centaines de
 * lignes identiques.
 */
export function journaliserLecture(etiquette: string, err: unknown): void {
  try {
    let racine: unknown = err;
    for (let i = 0; i < 5; i++) {
      const cause = (racine as { cause?: unknown } | null)?.cause;
      if (!cause || typeof cause !== "object") break;
      racine = cause;
    }
    const e = (racine ?? {}) as { code?: unknown; name?: unknown; message?: unknown };
    const code = typeof e.code === "string" ? e.code : "?";
    let message = typeof e.message === "string" ? e.message : "";
    if (message.startsWith("Failed query")) message = "requête en échec (texte non journalisé)";
    // Une erreur de syntaxe cite un extrait de la requête après « near ».
    if (code === "ER_PARSE_ERROR") message = message.split(" near ")[0];
    message = message.replace(/\s+/g, " ").trim().slice(0, 200) || (typeof e.name === "string" ? e.name : "erreur sans message");

    const cle = `${etiquette}|${code}|${message}`;
    const maintenant = Date.now();
    const vu = dernierJournal.get(cle);
    if (vu !== undefined && maintenant - vu < FENETRE_JOURNAL_MS) return;

    if (dernierJournal.size >= ENTREES_JOURNAL_MAX) {
      for (const [k, t] of dernierJournal) {
        if (maintenant - t >= FENETRE_JOURNAL_MS) dernierJournal.delete(k);
      }
      if (dernierJournal.size >= ENTREES_JOURNAL_MAX) dernierJournal.clear();
    }
    dernierJournal.set(cle, maintenant);
    console.error(`[lecture] ${etiquette} en échec, repli utilisé : ${code} ${message}`);
  } catch {
    // Une trace ne doit jamais faire échouer la lecture qu'elle accompagne.
  }
}

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    journaliserLecture("pages publiques", err);
    return fallback;
  }
}

export const getPublishedPosts = () =>
  safe(
    () =>
      db
        .select()
        .from(posts)
        .where(eq(posts.isDraft, false))
        .orderBy(desc(posts.publishedAt)),
    [],
  );

export const getLatestPosts = (limit = 3) =>
  safe(
    () =>
      db
        .select()
        .from(posts)
        .where(eq(posts.isDraft, false))
        .orderBy(desc(posts.publishedAt))
        .limit(limit),
    [],
  );

export const getPostBySlug = (slug: string) =>
  safe(
    async () => {
      const [row] = await db
        .select()
        .from(posts)
        .where(and(eq(posts.slug, slug), eq(posts.isDraft, false)))
        .limit(1);
      return row ?? null;
    },
    null,
  );

export const getEvents = (filter?: "upcoming" | "past") =>
  safe(() => {
    const now = new Date();
    const base = db.select().from(events);
    if (filter === "upcoming")
      return base.where(gte(events.startsAt, now)).orderBy(asc(events.startsAt));
    if (filter === "past")
      return base.where(lt(events.startsAt, now)).orderBy(desc(events.startsAt));
    return base.orderBy(desc(events.startsAt));
  }, []);

export const getHighlightEvents = () =>
  safe(
    () =>
      db
        .select()
        .from(events)
        .where(gte(events.startsAt, new Date()))
        .orderBy(asc(events.startsAt))
        .limit(3),
    [],
  );

export const getHomeGalleryImages = (limit = 3) =>
  safe(
    () =>
      db
        .select()
        .from(galleryItems)
        .where(
          and(
            eq(galleryItems.type, "photo"),
            eq(galleryItems.showOnHome, true),
          ),
        )
        .orderBy(asc(galleryItems.sortOrder), desc(galleryItems.createdAt))
        .limit(limit),
    [],
  );

export const getEventBySlug = (slug: string) =>
  safe(
    async () => {
      const [row] = await db
        .select()
        .from(events)
        .where(eq(events.slug, slug))
        .limit(1);
      return row ?? null;
    },
    null,
  );

export const getStaff = () =>
  safe(
    () =>
      db
        .select()
        .from(staff)
        .where(eq(staff.isActive, true))
        .orderBy(...triOrdonne(staff)),
    [],
  );

/** Le profil public d'une fiche ACTIVE, ou `null` : une fiche désactivée n'a plus de page. */
export const getFichePublique = (id: number) =>
  safe(
    async () => {
      const [row] = await db
        .select({
          id: staff.id,
          name: staff.name,
          role: staff.role,
          avatarUrl: staff.avatarUrl,
          description: staff.description,
          isStaff: staff.isStaff,
        })
        .from(staff)
        .where(and(eq(staff.id, id), eq(staff.isActive, true)))
        .limit(1);
      return row ?? null;
    },
    null,
  );

export const getGalleryCategories = () =>
  safe(
    () => db.select().from(galleryCategories).orderBy(asc(galleryCategories.sortOrder)),
    [],
  );

export const getGalleryCategoryBySlug = (slug: string) =>
  safe(
    async () => {
      const [row] = await db
        .select()
        .from(galleryCategories)
        .where(eq(galleryCategories.slug, slug))
        .limit(1);
      return row ?? null;
    },
    null,
  );

export const getGalleryItems = (categoryId: number) =>
  safe(
    () =>
      db
        .select()
        .from(galleryItems)
        .where(eq(galleryItems.categoryId, categoryId))
        .orderBy(asc(galleryItems.sortOrder)),
    [],
  );

export const getUncategorizedGalleryItems = () =>
  safe(
    async () => {
      const [items, cats] = await Promise.all([
        db.select().from(galleryItems).orderBy(asc(galleryItems.sortOrder)),
        db.select({ id: galleryCategories.id }).from(galleryCategories),
      ]);
      const valid = new Set(cats.map((c) => c.id));
      return items.filter(
        (it) => it.categoryId == null || !valid.has(it.categoryId),
      );
    },
    [],
  );

export const getOutfits = () =>
  safe(() => db.select().from(outfits).orderBy(asc(outfits.sortOrder)), []);

export const getPartners = () =>
  safe(() => db.select().from(partners).orderBy(asc(partners.sortOrder)), []);

export const getPartnerById = (id: number) =>
  safe(
    async () => {
      const rows = await db
        .select()
        .from(partners)
        .where(eq(partners.id, id))
        .limit(1);
      return rows[0] ?? null;
    },
    null,
  );

export const getPartnerPosts = (partnerId: number) =>
  safe(
    () =>
      db
        .select()
        .from(posts)
        .where(and(eq(posts.partnerId, partnerId), eq(posts.isDraft, false)))
        .orderBy(desc(posts.publishedAt)),
    [],
  );

export const getPartnerEvents = (partnerId: number) =>
  safe(
    () =>
      db
        .select()
        .from(events)
        .where(eq(events.partnerId, partnerId))
        .orderBy(desc(events.startsAt)),
    [],
  );

export const getPartnerGalleryItems = (partnerId: number) =>
  safe(
    () =>
      db
        .select()
        .from(galleryItems)
        .where(eq(galleryItems.partnerId, partnerId))
        .orderBy(asc(galleryItems.sortOrder)),
    [],
  );

export const getFaq = () =>
  safe(() => db.select().from(faqEntries).orderBy(asc(faqEntries.sortOrder)), []);

export const getHallOfFame = () =>
  safe(() => db.select().from(hallOfFame).orderBy(asc(hallOfFame.sortOrder)), []);

export const getPublishedGuestbook = () =>
  safe(
    () =>
      db
        .select()
        .from(guestbookEntries)
        .where(eq(guestbookEntries.status, "approved"))
        .orderBy(desc(guestbookEntries.createdAt)),
    [],
  );

export const isRecruitmentOpen = (type: "members" | "staff"): Promise<boolean> =>
  safe(
    async () => {
      const key = type === "members" ? "recruitment.open_members" : "recruitment.open_staff";
      const [row] = await db
        .select({ value: siteSettings.value })
        .from(siteSettings)
        .where(eq(siteSettings.key, key))
        .limit(1);
      return row?.value === "true" || row?.value === "1";
    },
    true,
  );

export const getStaffRecruitmentStatus = (): Promise<Record<string, boolean>> =>
  safe(
    async () => {
      const rows = await db
        .select({ key: siteSettings.key, value: siteSettings.value })
        .from(siteSettings)
        .where(
          or(
            eq(siteSettings.key, "recruitment.open_staff_dressage"),
            eq(siteSettings.key, "recruitment.open_staff_saut"),
            eq(siteSettings.key, "recruitment.open_staff_western"),
          ),
        );

      const status: Record<string, boolean> = {
        staff_dressage: true,
        staff_saut: true,
        staff_western: true,
      };

      for (const row of rows) {
        if (row.key === "recruitment.open_staff_dressage") {
          status.staff_dressage = row.value === "true" || row.value === "1";
        } else if (row.key === "recruitment.open_staff_saut") {
          status.staff_saut = row.value === "true" || row.value === "1";
        } else if (row.key === "recruitment.open_staff_western") {
          status.staff_western = row.value === "true" || row.value === "1";
        }
      }

      return status;
    },
    { staff_dressage: true, staff_saut: true, staff_western: true },
  );
