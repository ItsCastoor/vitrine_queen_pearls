import {
  mysqlTable,
  bigint,
  varchar,
  text,
  longtext,
  int,
  boolean,
  datetime,
  date,
  timestamp,
  mysqlEnum,
  index,
  uniqueIndex,
  primaryKey,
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
  /**
   * Staff (grande carte avec image en haut de la page « Équipe ») ou membre (petite
   * carte ronde, plus bas). Une case à part et non le texte du grade : le grade est
   * libre (« Dirigeante et Instructrice de Dressage »), il ne se trie pas.
   */
  isStaff: boolean("is_staff").notNull().default(false),
  /**
   * Compte Discord de la personne, en CHAÎNE (17 à 20 chiffres dépassent 2^53).
   * C'est lui qui rattache ses présences à sa fiche : le pseudo change, l'identifiant
   * jamais. Unique : un compte ne désigne qu'une fiche.
   */
  discordUserId: varchar("discord_user_id", { length: 20 }),
  /**
   * Suivi des présences (octobre 2026) — voir `lib/presences/suivi.ts`. Jours en
   * CHAÎNES (`mode: "string"`) : en `Date`, le fuseau du serveur se réintroduit.
   *
   * Arrivée : les semaines d'avant ne comptent pas, celle de l'arrivée non plus.
   */
  arriveeLe: date("arrivee_le", { mode: "string" }),
  /** Fin de la période d'essai ; nulle = pas (ou plus) en essai. */
  essaiJusquAu: date("essai_jusqu_au", { mode: "string" }),
  /** `quitte` (a quitté le club) ou `recalee` (essai non validé) ; nul = toujours membre. Une fiche partie est désactivée. */
  depart: varchar("depart", { length: 16 }),
  departLe: date("depart_le", { mode: "string" }),
  /**
   * Niveau d'aptitude (`lib/niveaux.ts`) : `debutant`, `intermediaire` ou `avance`. Il décide
   * de ce que la personne voit dans le Dictionnaire. Nul = pas encore attribué (compte comme
   * débutant, sauf pour le staff, qui voit tout). Colonne ajoutée après coup
   * (`npm run db:setup-niveaux`) : à installer AVANT de déployer le code qui la lit — un
   * `select()` de la table la demande, et son absence ferait échouer toutes les lectures de fiches.
   */
  niveau: varchar("niveau", { length: 16 }),
}, (t) => [uniqueIndex("staff_discord_user_id").on(t.discordUserId)]);

/**
 * Le Dictionnaire : une entrée par figure (ou base) de dressage, rangée par niveau.
 * Ce qu'un membre en voit dépend de son niveau (`lib/niveaux.ts`, `lib/dictionnaire/core.ts`).
 * Table créée par `npm run db:setup-niveaux`.
 */
export const figures = mysqlTable("figures", {
  id: id(),
  name: varchar("name", { length: 191 }).notNull(),
  /** `figure` ou `base` : les « bases » s'affichent à part, avant les figures. Sans lien avec la grille d'examen. */
  kind: varchar("kind", { length: 16 }).notNull().default("figure"),
  /** `debutant` | `intermediaire` | `avance` : le niveau À PARTIR duquel on la voit. */
  level: varchar("level", { length: 16 }).notNull(),
  description: text("description"),
  imageUrl: varchar("image_url", { length: 512 }),
  /** Lien vers une vidéo (http / https seulement : voir `lienSur`, `lib/dictionnaire/core.ts`). */
  videoUrl: varchar("video_url", { length: 512 }),
  sortOrder: int("sort_order").notNull().default(0),
  isPublished: boolean("is_published").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("figures_level").on(t.level, t.sortOrder)]);

/**
 * Un examen de niveau passé par une membre (`lib/examens/core.ts`). Supprimé avec sa fiche (clé
 * étrangère) : un examen sans titulaire n'a pas de sens. Tables créées par `npm run db:setup-examens`.
 */
export const exams = mysqlTable("exams", {
  id: id(),
  staffId: bigint("staff_id", { mode: "number", unsigned: true }).notNull(),
  /** Le niveau EXAMINÉ (`debutant` | `intermediaire` | `avance`) : réussi, il ouvre celui d'au-dessus. */
  level: varchar("level", { length: 16 }).notNull(),
  examDate: date("exam_date", { mode: "string" }).notNull(),
  /** Texte libre (qui a évalué), proposé avec le nom de l'administratrice connectée. */
  evaluator: varchar("evaluator", { length: 191 }),
  horse: varchar("horse", { length: 191 }),
  place: varchar("place", { length: 191 }),
  observations: text("observations"),
  /** `valide` | `a_retravailler` | `nouvelle_evaluation` ; `NULL` = en cours. */
  result: varchar("result", { length: 24 }),
  /** 0 : reprise d'un examen passé avant le site, sans grille (la note est alors facultative). */
  withGrid: boolean("with_grid").notNull().default(true),
  /** Reprise sans grille : la note du procès-verbal, en DIXIÈMES (0 à 200). */
  manualNoteTenths: int("manual_note_tenths"),
  /** Posé UNE fois, au passage à « validé » : c'est lui qui dit que le niveau de la fiche a déjà monté. */
  validatedAt: timestamp("validated_at"),
  diplomaSentAt: timestamp("diploma_sent_at"),
  /** Le message Discord du diplôme (pour le retrouver si on le renvoie). */
  diplomaMessageId: varchar("diploma_message_id", { length: 32 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("exams_staff").on(t.staffId, t.examDate)]);

/**
 * Une ligne de la grille d'un examen : PHOTOGRAPHIÉE à la création d'après la grille du niveau
 * (`GRILLES` dans `lib/examens/grille.ts`, le document du club) : `label`, `kind`, et `sort_order` = le numéro de ligne,
 * la clé du formulaire. Modifier la liste ensuite ne réécrit pas l'histoire d'un examen passé.
 * `figure_id` n'est plus écrit (la grille ne dépend pas du Dictionnaire) ; la colonne est gardée
 * sans usage, pour ne pas avoir à migrer. Ce n'est pas une clé étrangère.
 */
export const examItems = mysqlTable("exam_items", {
  id: id(),
  examId: bigint("exam_id", { mode: "number", unsigned: true }).notNull(),
  figureId: bigint("figure_id", { mode: "number", unsigned: true }),
  label: varchar("label", { length: 191 }).notNull(),
  kind: varchar("kind", { length: 16 }).notNull().default("figure"),
  /** `acquis` | `en_cours` | `non_maitrise` ; `NULL` = pas encore noté. */
  rating: varchar("rating", { length: 16 }),
  sortOrder: int("sort_order").notNull().default(0),
}, (t) => [index("exam_items_exam").on(t.examId, t.sortOrder)]);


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

/* ─── Emploi du temps ─────────────────────────────────────────────────────── */

/**
 * Créneau récurrent : le gabarit du programme hebdomadaire.
 *
 * Les horaires sont des chaînes « HH:MM », pas des timestamps. Un créneau n'a
 * pas de date : « tous les lundis à 21h » vaut pour toutes les semaines, y
 * compris celles où l'on passe à l'heure d'été. Stocker un instant obligerait à
 * choisir un fuseau et décalerait le programme deux fois par an.
 */
export const scheduleSlots = mysqlTable("schedule_slots", {
  id: id(),
  title: varchar("title", { length: 191 }).notNull(),
  description: text("description"),
  /** ISO 8601 : 1 = lundi … 7 = dimanche. */
  dayOfWeek: int("day_of_week").notNull(),
  startTime: varchar("start_time", { length: 5 }).notNull(),
  endTime: varchar("end_time", { length: 5 }),
  category: varchar("category", { length: 32 }).notNull().default("autre"),
  /** 1 = toutes les semaines, 2 = une semaine sur deux, etc. */
  intervalWeeks: int("interval_weeks").notNull().default(1),
  /**
   * Semaine de référence du calcul d'intervalle. Sans elle, « une semaine sur
   * deux » n'aurait aucun point de départ et basculerait selon le calendrier.
   */
  anchorDate: date("anchor_date", { mode: "string" }),
  /** Bornes de validité : un programme d'été, une activité arrêtée. */
  startsOn: date("starts_on", { mode: "string" }),
  endsOn: date("ends_on", { mode: "string" }),
  isActive: boolean("is_active").notNull().default(true),
  /**
   * Qui le rappel de 18 h prévient dans Discord : « everyone » ou des identifiants de
   * rôles séparés par des virgules (`lib/schedule/mentions.ts`). Null = le réglage du
   * site. Colonne ajoutée après coup (`npm run db:setup-schedule`) : à installer AVANT
   * de déployer le code qui la lit, sinon la lecture du programme échoue.
   */
  mentions: varchar("mentions", { length: 500 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Exception sur une occurrence précise.
 *
 * C'est ce qui permet de changer le programme d'UNE semaine sans toucher aux
 * suivantes : au lieu de modifier le créneau récurrent, on pose une exception
 * datée qui l'annule ou le remplace ce jour-là.
 *
 * `slotId` nul = ajout ponctuel, qui n'annule ni ne remplace rien.
 */
export const scheduleOverrides = mysqlTable("schedule_overrides", {
  id: id(),
  slotId: bigint("slot_id", { mode: "number", unsigned: true }),
  /** Jour concerné. Avec slotId, identifie une occurrence et une seule. */
  date: date("date", { mode: "string" }).notNull(),
  action: mysqlEnum("action", ["cancel", "replace", "add"]).notNull(),
  /** Champs de remplacement. Null = on garde la valeur du créneau d'origine. */
  title: varchar("title", { length: 191 }),
  description: text("description"),
  startTime: varchar("start_time", { length: 5 }),
  endTime: varchar("end_time", { length: 5 }),
  category: varchar("category", { length: 32 }),
  /** Motif affiché quand une séance est annulée. */
  reason: varchar("reason", { length: 191 }),
  /** Qui prévenir ce jour-là. Null = le choix du créneau, ou le réglage du site pour un ajout. */
  mentions: varchar("mentions", { length: 500 }),
  createdAt: createdAt(),
});

export const scheduleOverridesRelations = relations(scheduleOverrides, ({ one }) => ({
  slot: one(scheduleSlots, {
    fields: [scheduleOverrides.slotId],
    references: [scheduleSlots.id],
  }),
}));

/* ─── Comptes rendus de séance ────────────────────────────────────────────── */

/**
 * Ce qu'on a fait à une séance donnée : un texte et des photos.
 *
 * Rattaché à UNE occurrence datée, désignée par sa clé stable — la même qui
 * circule déjà dans les URL de l'admin. `slotId` et `overrideId` sont dupliqués
 * à côté, non pour identifier, mais pour pouvoir répondre vite à « ce créneau
 * porte-t-il une fiche ? » : c'est ce qui permet de refuser une suppression qui
 * emporterait des photos.
 */
export const scheduleReports = mysqlTable("schedule_reports", {
  id: id(),
  /** `slot-<id>-<date>`, `extra-<id>` ou `event-<id>`. Une fiche par occurrence. */
  occurrenceKey: varchar("occurrence_key", { length: 64 }).notNull().unique(),
  /** Date de la séance. Dupliquée pour lister sans décoder la clé. */
  date: date("date", { mode: "string" }).notNull(),
  /** Créneau récurrent concerné, s'il y en a un. */
  slotId: bigint("slot_id", { mode: "number", unsigned: true }),
  /** Exception concernée — cas d'une activité ajoutée ponctuellement. */
  overrideId: bigint("override_id", { mode: "number", unsigned: true }),
  /** Titre propre au compte rendu. Vide = celui de la séance. */
  title: varchar("title", { length: 191 }),
  content: text("content"),
  /** Publié : visible des visiteurs. Sinon, brouillon réservé à l'admin. */
  isPublished: boolean("is_published").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Les photos d'un compte rendu, dans l'ordre voulu. */
export const scheduleReportImages = mysqlTable("schedule_report_images", {
  id: id(),
  reportId: bigint("report_id", { mode: "number", unsigned: true }).notNull(),
  url: varchar("url", { length: 512 }).notNull(),
  caption: varchar("caption", { length: 255 }),
  sortOrder: int("sort_order").notNull().default(0),
  createdAt: createdAt(),
});

/**
 * Les rappels de cours deja postes dans Discord.
 *
 * Une ligne ne dit qu'une chose : « ce rappel-la est parti ». L'unicite du
 * couple (occurrence, type) est la garantie reelle qu'il ne part pas deux fois,
 * et non la memoire du processus : la tache planifiee peut se declencher deux
 * fois, la route peut etre appelee a la main, et le site peut redemarrer entre
 * les deux.
 *
 * `kind` accueille d'autres moments de rappel sans changer la table.
 */
export const scheduleReminders = mysqlTable(
  "schedule_reminders",
  {
    id: id(),
    /** Meme forme que `Occurrence.key` : slot-<id>-<date>, extra-<id>, event-<id>,
     *  plus `jour-<date>` pour une journee sans seance. */
    occurrenceKey: varchar("occurrence_key", { length: 64 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull(),
    // Declaree a la main, et pas par le helper `createdAt()` : celui-ci fixe le
    // nom de colonne a `created_at`, que le nom du champ TypeScript ne renomme
    // pas. L'insertion visait alors une colonne qui n'existe pas, et le rappel
    // ne partait jamais.
    sentAt: timestamp("sent_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  // L'unicite EST la garantie anti-doublon, et elle doit donc figurer ici et pas
  // seulement dans `scripts/setup-reminders.ts` : declaree uniquement dans le
  // script, elle disparaitrait de toute migration engendree depuis ce schema, et
  // le jour ou la table serait recreee par `db:push` la seule chose qui empeche
  // de poster deux fois dans le salon s'en irait sans bruit.
  (t) => [uniqueIndex("schedule_reminders_occurrence_kind").on(t.occurrenceKey, t.kind)],
);

export const scheduleReportsRelations = relations(scheduleReports, ({ many }) => ({
  images: many(scheduleReportImages),
}));

export const scheduleReportImagesRelations = relations(scheduleReportImages, ({ one }) => ({
  report: one(scheduleReports, {
    fields: [scheduleReportImages.reportId],
    references: [scheduleReports.id],
  }),
}));

/*
 * Plus de table « absences » ici : le club annonce ses PRÉSENCES depuis octobre 2026.
 * La table existe encore en base, vide et lue par personne (sauvegarde du 30/10/2026
 * dans `sauvegardes/`) ; on peut la supprimer à la main quand le club est sûr.
 */

/* ─── Présences ───────────────────────────────────────────────────────────── */

/**
 * Une présence annoncée : telle personne viendra à telle activité de l'emploi du
 * temps. Remplace les absences depuis octobre 2026 (le club recommence) ; les règles
 * vivent dans `lib/presences/core.ts`.
 *
 * L'activité est désignée par sa clé d'occurrence (`slot-<id>-<date>`, `extra-<id>`,
 * `event-<id>`), stable à l'annulation comme à la modification. UNIQUE sur
 * (compte, activité) : s'annoncer deux fois ne crée pas deux présences, et deux
 * clics rapprochés non plus.
 */
export const presences = mysqlTable("presences", {
  id: id(),
  /** En CHAÎNE : 17 à 20 chiffres dépassent 2^53. Rattache la présence à une fiche. */
  discordUserId: varchar("discord_user_id", { length: 20 }).notNull(),
  /** Pseudo au moment de l'annonce : le seul nom d'un compte sans fiche. */
  discordUsername: varchar("discord_username", { length: 100 }).notNull(),
  occurrenceKey: varchar("occurrence_key", { length: 64 }).notNull(),
  /** Jour de l'activité : une semaine se lit d'un coup, par cet index. */
  date: date("date", { mode: "string" }).notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("presences_compte_activite").on(t.discordUserId, t.occurrenceKey)]);

/**
 * Une semaine EXCUSÉE par l'administration (absence justifiée, « abs ») : elle ne
 * compte pas dans l'obligation du membre. Les membres ne la déclarent pas eux-mêmes.
 * Supprimée avec sa fiche (clé étrangère).
 */
export const semainesExcusees = mysqlTable("semaines_excusees", {
  id: id(),
  staffId: bigint("staff_id", { mode: "number", unsigned: true }).notNull(),
  /** Le lundi de la semaine. */
  lundi: date("lundi", { mode: "string" }).notNull(),
  motif: varchar("motif", { length: 191 }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("semaines_excusees_fiche_lundi").on(t.staffId, t.lundi)]);

/**
 * Une « deuxième chance » donnée par l'administration à un membre sous le minimum :
 * une semaine pour faire ses 2 activités. L'issue (en cours, réussie, échouée) se
 * CALCULE d'après les présences (`issueDeuxiemeChance`), elle n'est pas stockée.
 */
export const deuxiemesChances = mysqlTable("deuxiemes_chances", {
  id: id(),
  staffId: bigint("staff_id", { mode: "number", unsigned: true }).notNull(),
  lundi: date("lundi", { mode: "string" }).notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("deuxiemes_chances_fiche_lundi").on(t.staffId, t.lundi)]);

/* ─── Espace membre ───────────────────────────────────────────────────────── */

/**
 * La description publique qu'un membre PROPOSE depuis son espace.
 *
 * Rien ne paraît sur la page « Équipe » avant que l'administration ne l'accepte :
 * c'est alors `staff.description` qui change, et la proposition disparaît. Refusée,
 * elle reste, avec son motif, pour que le membre la retravaille.
 *
 * Une seule proposition par fiche. En proposer une nouvelle REMPLACE la précédente
 * sous un NOUVEL identifiant : l'admin accepte un identifiant, donc jamais un texte
 * qu'elle n'a pas lu (le membre a pu le changer pendant qu'elle relisait).
 *
 * Supprimée avec sa fiche (clé étrangère, `ON DELETE CASCADE`).
 */
export const staffDescriptionRequests = mysqlTable("staff_description_requests", {
  id: id(),
  staffId: bigint("staff_id", { mode: "number", unsigned: true }).notNull(),
  /**
   * Le compte Discord qui l'a écrite. L'espace membre ne montre que ce que le compte
   * CONNECTÉ a écrit : une fiche reliée par erreur au compte de quelqu'un d'autre ne
   * lui livre pas le texte du vrai titulaire.
   */
  discordUserId: varchar("discord_user_id", { length: 20 }).notNull(),
  /** Le texte proposé. Vide : le membre demande le retrait de sa description. */
  text: text("text").notNull(),
  /** `pending` en attente, `rejected` refusée. Acceptée, la ligne n'existe plus. */
  status: varchar("status", { length: 16 }).notNull().default("pending"),
  rejectReason: varchar("reject_reason", { length: 500 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("staff_description_requests_staff").on(t.staffId)]);

/**
 * Les infos privées d'un membre : visibles de lui seul et de l'administration.
 *
 * Une ligne par info, et non une colonne : la liste des champs vit dans
 * `lib/membre/infos.ts`, et en ajouter un ne demande aucune migration. Une info
 * vidée est supprimée. Supprimées avec leur fiche (clé étrangère).
 */
export const staffPrivateInfos = mysqlTable("staff_private_infos", {
  staffId: bigint("staff_id", { mode: "number", unsigned: true }).notNull(),
  infoKey: varchar("info_key", { length: 64 }).notNull(),
  /** Le compte qui l'a écrite : le membre ne relit que les siennes (voir les propositions). */
  discordUserId: varchar("discord_user_id", { length: 20 }).notNull(),
  value: text("value").notNull(),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ name: "staff_private_infos_pk", columns: [t.staffId, t.infoKey] })]);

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
export type PresenceRow = typeof presences.$inferSelect;
export type ScheduleReport = typeof scheduleReports.$inferSelect;
export type ScheduleReportImage = typeof scheduleReportImages.$inferSelect;
export type ScheduleReminder = typeof scheduleReminders.$inferSelect;
export type ScheduleSlot = typeof scheduleSlots.$inferSelect;
export type ScheduleOverride = typeof scheduleOverrides.$inferSelect;
export type StaffDescriptionRequest = typeof staffDescriptionRequests.$inferSelect;
