import {
  mysqlTable,
  bigint,
  varchar,
  text,
  longtext,
  int,
  boolean,
  datetime,
  timestamp,
  mysqlEnum,
} from "drizzle-orm/mysql-core";
import { relations, sql } from "drizzle-orm";

const id = () => bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey();

const createdAt = () =>
  timestamp("created_at").notNull().default(sql`CURRENT_TIMESTAMP`);
const updatedAt = () =>
  timestamp("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`).onUpdateNow();

/* ─── Rôles & permissions ─────────────────────────────────────────────────── */

export const roles = mysqlTable("roles", {
  id: id(),
  name: varchar("name", { length: 64 }).notNull().unique(),
  description: text("description"),
  createdAt: createdAt(),
});

/**
 * Une ligne = un module accordé à un rôle.
 * Si aucune ligne n'existe pour un (roleId, moduleKey), l'accès est refusé.
 */
export const rolePermissions = mysqlTable("role_permissions", {
  id: id(),
  roleId: bigint("role_id", { mode: "number", unsigned: true }).notNull(),
  moduleKey: varchar("module_key", { length: 64 }).notNull(),
});

export const rolesRelations = relations(roles, ({ many }) => ({
  permissions: many(rolePermissions),
  admins: many(admins),
}));

export const rolePermissionsRelations = relations(rolePermissions, ({ one }) => ({
  role: one(roles, { fields: [rolePermissions.roleId], references: [roles.id] }),
}));

/* ─── Admins ──────────────────────────────────────────────────────────────── */

export const admins = mysqlTable("admins", {
  id: id(),
  username: varchar("username", { length: 64 }).notNull().unique(),
  passwordHash: varchar("password_hash", { length: 255 }).notNull().default(""),
  /** Désactiver la connexion sans supprimer le compte. */
  isEnabled: boolean("is_enabled").notNull().default(true),
  /** Rôle attribué — obligatoire pour accéder à l'admin. */
  roleId: bigint("role_id", { mode: "number", unsigned: true }),
  /** Lien optionnel vers la fiche membre publique (table staff). */
  staffId: bigint("staff_id", { mode: "number", unsigned: true }),
  /** Token à usage unique pour la création du mot de passe au premier accès. Effacé après usage. */
  setupToken: varchar("setup_token", { length: 64 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const adminsRelations = relations(admins, ({ one }) => ({
  role: one(roles, { fields: [admins.roleId], references: [roles.id] }),
}));

export const siteSettings = mysqlTable("site_settings", {
  key: varchar("key", { length: 128 }).primaryKey(),
  value: longtext("value"),
  updatedAt: updatedAt(),
});

export const posts = mysqlTable("posts", {
  id: id(),
  slug: varchar("slug", { length: 191 }).notNull().unique(),
  title: varchar("title", { length: 255 }).notNull(),
  excerpt: text("excerpt"),
  body: longtext("body"),
  coverUrl: varchar("cover_url", { length: 512 }),
  publishedAt: datetime("published_at"),
  isDraft: boolean("is_draft").notNull().default(true),
  partnerId: bigint("partner_id", { mode: "number", unsigned: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const events = mysqlTable("events", {
  id: id(),
  slug: varchar("slug", { length: 191 }).notNull().unique(),
  title: varchar("title", { length: 255 }).notNull(),
  excerpt: text("excerpt"),
  body: longtext("body"),
  coverUrl: varchar("cover_url", { length: 512 }),
  startsAt: datetime("starts_at"),
  endsAt: datetime("ends_at"),
  status: mysqlEnum("status", ["upcoming", "past"]).notNull().default("upcoming"),
  isHighlight: boolean("is_highlight").notNull().default(false),
  partnerId: bigint("partner_id", { mode: "number", unsigned: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const galleryCategories = mysqlTable("gallery_categories", {
  id: id(),
  slug: varchar("slug", { length: 191 }).notNull().unique(),
  name: varchar("name", { length: 191 }).notNull(),
  description: text("description"),
  sortOrder: int("sort_order").notNull().default(0),
});

export const galleryItems = mysqlTable("gallery_items", {
  id: id(),
  categoryId: bigint("category_id", { mode: "number", unsigned: true }),
  type: mysqlEnum("type", ["photo", "video"]).notNull().default("photo"),
  url: varchar("url", { length: 512 }).notNull(),
  thumbnailUrl: varchar("thumbnail_url", { length: 512 }),
  caption: varchar("caption", { length: 255 }),
  sortOrder: int("sort_order").notNull().default(0),
  showOnHome: boolean("show_on_home").notNull().default(false),
  partnerId: bigint("partner_id", { mode: "number", unsigned: true }),
  createdAt: createdAt(),
});

export const outfits = mysqlTable("outfits", {
  id: id(),
  name: varchar("name", { length: 191 }).notNull(),
  description: text("description"),
  colorsJson: text("colors_json"),
  horse: varchar("horse", { length: 191 }),
  imageUrl: varchar("image_url", { length: 512 }),
  sortOrder: int("sort_order").notNull().default(0),
});

export const staff = mysqlTable("staff", {
  id: id(),
  name: varchar("name", { length: 191 }).notNull(),
  role: varchar("role", { length: 191 }).notNull(),
  avatarUrl: varchar("avatar_url", { length: 512 }),
  description: text("description"),
  sortOrder: int("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

export const partners = mysqlTable("partners", {
  id: id(),
  name: varchar("name", { length: 191 }).notNull(),
  logoUrl: varchar("logo_url", { length: 512 }),
  url: varchar("url", { length: 512 }),
  description: text("description"),
  members: text("members"),
  scheduleJson: text("schedule_json"),
  sortOrder: int("sort_order").notNull().default(0),
});

export const faqEntries = mysqlTable("faq_entries", {
  id: id(),
  question: varchar("question", { length: 512 }).notNull(),
  answer: text("answer").notNull(),
  sortOrder: int("sort_order").notNull().default(0),
});

export const hallOfFame = mysqlTable("hall_of_fame", {
  id: id(),
  title: varchar("title", { length: 255 }).notNull(),
  subtitle: varchar("subtitle", { length: 255 }),
  body: text("body"),
  imageUrl: varchar("image_url", { length: 512 }),
  year: varchar("year", { length: 16 }),
  sortOrder: int("sort_order").notNull().default(0),
});

export const guestbookEntries = mysqlTable("guestbook_entries", {
  id: id(),
  author: varchar("author", { length: 191 }).notNull(),
  message: text("message").notNull(),
  isPublished: boolean("is_published").notNull().default(false),
  status: mysqlEnum("status", ["pending", "approved", "rejected"])
    .notNull()
    .default("pending"),
  createdAt: createdAt(),
});

export const recruitmentApplications = mysqlTable("recruitment_applications", {
  id: id(),
  pseudo: varchar("pseudo", { length: 191 }).notNull(),
  discord: varchar("discord", { length: 191 }),
  age: varchar("age", { length: 32 }),
  type: mysqlEnum("type", ["member", "staff"]).notNull().default("member"),
  message: text("message"),
  answers: text("answers"),
  status: mysqlEnum("status", ["new", "read", "accepted", "rejected"])
    .notNull()
    .default("new"),
  createdAt: createdAt(),
});

export const media = mysqlTable("media", {
  id: id(),
  filename: varchar("filename", { length: 255 }).notNull(),
  path: varchar("path", { length: 512 }).notNull(),
  mime: varchar("mime", { length: 128 }).notNull(),
  size: int("size").notNull().default(0),
  uploadedAt: createdAt(),
});

export const partnershipApplications = mysqlTable("partnership_applications", {
  id: id(),
  clubName: varchar("club_name", { length: 191 }).notNull(),
  server: varchar("server", { length: 191 }),
  contactName: varchar("contact_name", { length: 191 }),
  contact: varchar("contact", { length: 255 }),
  links: varchar("links", { length: 512 }),
  message: text("message"),
  answers: text("answers"),
  logoUrl: varchar("logo_url", { length: 512 }),
  status: mysqlEnum("status", ["new", "read", "accepted", "rejected"])
    .notNull()
    .default("new"),
  createdAt: createdAt(),
});

/**
 * Surcharge d'un formulaire dynamique (candidature membre, instructrice,
 * partenariat). Une ligne = un formulaire modifié depuis l'admin, en JSON
 * (`FormDefinition`, voir lib/forms/types.ts). Pas de ligne : c'est la version
 * d'origine, conservée dans le code (lib/forms/registry.ts), qui s'affiche.
 * Créée par `npm run db:setup-forms`.
 */
export const formDefinitions = mysqlTable("form_definitions", {
  formKey: varchar("form_key", { length: 64 }).primaryKey(),
  definition: longtext("definition").notNull(),
  updatedAt: updatedAt(),
});

export type Role = typeof roles.$inferSelect;
export type RolePermission = typeof rolePermissions.$inferSelect;
export type Admin = typeof admins.$inferSelect;
export type Post = typeof posts.$inferSelect;
export type EventRow = typeof events.$inferSelect;
export type GalleryCategory = typeof galleryCategories.$inferSelect;
export type GalleryItem = typeof galleryItems.$inferSelect;
export type Outfit = typeof outfits.$inferSelect;
export type StaffMember = typeof staff.$inferSelect;
export type Partner = typeof partners.$inferSelect;
export type FaqEntry = typeof faqEntries.$inferSelect;
export type HallOfFameEntry = typeof hallOfFame.$inferSelect;
export type GuestbookEntry = typeof guestbookEntries.$inferSelect;
export type RecruitmentApplication = typeof recruitmentApplications.$inferSelect;
export type PartnershipApplication = typeof partnershipApplications.$inferSelect;
export type MediaItem = typeof media.$inferSelect;
