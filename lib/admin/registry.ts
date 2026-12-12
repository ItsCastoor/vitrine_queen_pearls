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
  recruitmentApplications,
  scheduleSlots,
  figures,
} from "@/lib/db/schema";
import { DEPARTS, DUREE_ESSAI_JOURS } from "@/lib/presences/suivi";
import { NIVEAUX } from "@/lib/niveaux";
import { GENRES } from "@/lib/dictionnaire/core";
import type { MySqlTable } from "drizzle-orm/mysql-core";

export type FieldType =
  | "text"
  | "textarea"
  | "markdown"
  | "number"
  | "boolean"
  | "date"
  | "datetime"
  | "time"
  | "image"
  | "select"
  | "schedule"
  | "mentions"
  | "role-fields";

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: { value: string; label: string }[];
  uploadCategory?: string;
  help?: string;
  /** N'affiche ce champ que si un autre champ a la valeur indiquée. */
  showIf?: { field: string; value: string | string[] };
  /** Champ d'interface non persisté en base (ex. coche de bascule). */
  virtual?: boolean;
  /**
   * Valeur proposée à la CRÉATION seulement (le formulaire « Nouveau » démarre sinon vide, cases
   * décochées). Sert aux cases qu'on veut cochées d'office — une figure créée « non visible »
   * disparaîtrait sans un mot. N'agit jamais sur une fiche existante.
   */
  defaut?: string | number | boolean;
  /** Remplit dynamiquement les options depuis la base au rendu. */
  dynamicOptions?: "partners" | "comptes-discord" | "roles-mentionnables";
}

export interface ResourceDef {
  key: string;
  label: string;
  labelSingular: string;
  table: MySqlTable;
  fields: FieldDef[];
  listColumns: { name: string; label: string }[];
  /**
   * Fragment SQL de tri de la liste admin (défaut : le plus récent d'abord). Écrit dans ce
   * fichier, jamais construit depuis une saisie : il est injecté tel quel.
   */
  orderBy?: string;
  /**
   * Liste réordonnable par glisser-déposer (colonne `sort_order`). Le départage
   * range les lignes de même rang : `recent` met les plus récentes d'abord.
   * Ne JAMAIS mettre `sortOrder` dans `fields` d'une telle ressource : un nombre
   * saisi dans le formulaire écraserait l'ordre glissé à chaque enregistrement.
   */
  ordre?: { departage: "ancien" | "recent" };
  canCreate?: boolean;
  /** Si défini, le slug est généré automatiquement à partir de ce champ. */
  slugFrom?: string;
}

export const RESOURCES: Record<string, ResourceDef> = {
  posts: {
    key: "posts",
    label: "Journal",
    labelSingular: "Article",
    table: posts,
    canCreate: true,
    slugFrom: "title",
    listColumns: [
      { name: "title", label: "Titre" },
      { name: "isDraft", label: "Brouillon" },
      { name: "publishedAt", label: "Publié le" },
    ],
    fields: [
      { name: "title", label: "Titre", type: "text", required: true },
      { name: "excerpt", label: "Accroche", type: "textarea" },
      { name: "body", label: "Contenu", type: "markdown" },
      { name: "coverUrl", label: "Image de couverture", type: "image", uploadCategory: "posts" },
      { name: "publishedAt", label: "Date de publication", type: "datetime" },
      { name: "isDraft", label: "Brouillon (non visible)", type: "boolean" },
      { name: "isCollab", label: "Lié à une collaboration", type: "boolean", virtual: true },
      {
        name: "partnerId",
        label: "Partenaire associé",
        type: "select",
        dynamicOptions: "partners",
        showIf: { field: "isCollab", value: "true" },
      },
    ],
  },
  evenements: {
    key: "evenements",
    label: "Événements",
    labelSingular: "Événement",
    table: events,
    canCreate: true,
    slugFrom: "title",
    listColumns: [
      { name: "title", label: "Titre" },
      { name: "startsAt", label: "Début" },
    ],
    fields: [
      { name: "title", label: "Titre", type: "text", required: true },
      { name: "excerpt", label: "Accroche", type: "textarea" },
      { name: "body", label: "Description", type: "markdown" },
      { name: "coverUrl", label: "Image", type: "image", uploadCategory: "events" },
      { name: "startsAt", label: "Date de début", type: "datetime" },
      { name: "endsAt", label: "Date de fin", type: "datetime" },
      { name: "isHighlight", label: "Mettre en avant (accueil)", type: "boolean" },
      { name: "isCollab", label: "Lié à une collaboration", type: "boolean", virtual: true },
      {
        name: "partnerId",
        label: "Partenaire associé",
        type: "select",
        dynamicOptions: "partners",
        showIf: { field: "isCollab", value: "true" },
      },
    ],
  },
  "emploi-du-temps": {
    key: "emploi-du-temps",
    label: "Emploi du temps",
    labelSingular: "Créneau",
    table: scheduleSlots,
    canCreate: true,
    listColumns: [
      { name: "title", label: "Activité" },
      { name: "startTime", label: "Heure" },
    ],
    fields: [
      { name: "title", label: "Activité", type: "text", required: true },
      {
        name: "dayOfWeek",
        label: "Jour",
        type: "select",
        required: true,
        options: [
          { value: "1", label: "Lundi" },
          { value: "2", label: "Mardi" },
          { value: "3", label: "Mercredi" },
          { value: "4", label: "Jeudi" },
          { value: "5", label: "Vendredi" },
          { value: "6", label: "Samedi" },
          { value: "7", label: "Dimanche" },
        ],
        help: "Le programme récurrent n'a pas d'historique : changer le jour déplace aussi les semaines déjà passées, où l'activité n'a pas eu lieu ce jour-là, et les photos posées sur ces séances cessent d'être trouvables — elles reviennent si l'on remet le jour d'origine. Pour déplacer durablement une activité, donnez une date de fin à ce créneau dans « Jusqu'au » et créez-en un nouveau.",
      },
      { name: "startTime", label: "Début", type: "time", required: true },
      { name: "endTime", label: "Fin", type: "time" },
      {
        name: "category",
        label: "Catégorie",
        type: "select",
        options: [
          { value: "dressage", label: "Dressage" },
          { value: "saut", label: "Saut & Cross" },
          { value: "balade", label: "Balade" },
          { value: "libre", label: "Activité libre" },
          { value: "tournage", label: "Tournage & Photo" },
          { value: "evenement", label: "Événement" },
          { value: "repos", label: "Repos" },
          { value: "autre", label: "Autre" },
        ],
        help: "Détermine la couleur de la carte dans le calendrier.",
      },
      { name: "description", label: "Description", type: "textarea" },
      {
        name: "mentions",
        label: "Qui prévenir à 18 h",
        type: "mentions",
        dynamicOptions: "roles-mentionnables",
        help: "Le rappel Discord mentionne les rôles cochés. Une séance précise peut en choisir d'autres, depuis l'emploi du temps.",
      },
      {
        name: "intervalWeeks",
        label: "Répétition",
        type: "number",
        help: "1 = toutes les semaines, 2 = une semaine sur deux, 3 = une sur trois… Comme pour le jour, la modification vaut aussi pour les semaines passées : les séances qui n'y tombent plus disparaissent de l'historique, photos comprises.",
      },
      {
        name: "anchorDate",
        label: "Semaine de référence",
        type: "date",
        help: "Utile seulement si la répétition est supérieure à 1 : indique une semaine où l'activité a bien lieu. Sans elle, l'activité revient toutes les semaines.",
      },
      {
        name: "startsOn",
        label: "À partir du",
        type: "date",
        help: "Laisser vide pour une activité sans date de début.",
      },
      {
        name: "endsOn",
        label: "Jusqu'au",
        type: "date",
        help: "Laisser vide pour une activité qui continue indéfiniment.",
      },
      {
        name: "isActive",
        label: "Affiché dans le calendrier",
        type: "boolean",
        help: "Décocher suspend l'activité sans la supprimer, ni perdre ses exceptions.",
      },
    ],
  },
  staff: {
    key: "staff",
    label: "Équipe & membres",
    labelSingular: "Fiche",
    table: staff,
    canCreate: true,
    ordre: { departage: "ancien" },
    listColumns: [
      { name: "name", label: "Nom" },
      { name: "role", label: "Rôle" },
      { name: "isStaff", label: "Staff" },
      { name: "niveau", label: "Niveau" },
      { name: "arriveeLe", label: "Arrivée" },
      { name: "isActive", label: "Actif" },
    ],
    fields: [
      { name: "name", label: "Nom", type: "text", required: true },
      { name: "role", label: "Rôle", type: "text", required: true },
      {
        name: "isStaff",
        label: "Fait partie du staff",
        type: "boolean",
        help: "Cochée : grande carte avec son image, son grade et son nom, en haut de la page « Équipe ». Décochée : parmi les membres, plus bas.",
      },
      {
        name: "niveau",
        label: "Niveau",
        type: "select",
        options: [
          { value: "", label: "— Non attribué —" },
          ...NIVEAUX.map((n) => ({ value: n.id, label: n.libelle })),
        ],
        help: "Ce que la personne voit dans le Dictionnaire : les figures de son niveau et des niveaux en dessous. Une fiche de membre qui entre dans le club commence au niveau Débutant ; sans niveau, elle compte aussi comme débutante. Le staff voit tout, quel que soit son niveau. Quand le niveau change, le bot ajuste le rôle Discord de la personne si son compte est relié.",
      },
      { name: "avatarUrl", label: "Photo / Avatar", type: "image", uploadCategory: "staff" },
      { name: "description", label: "Description", type: "textarea" },
      {
        name: "discordUserId",
        label: "Compte Discord",
        type: "select",
        dynamicOptions: "comptes-discord",
        help: "Relie la fiche aux présences que ce compte annonce, sur le site ou sur Discord, et lui ouvre l'espace membre. Un compte ne peut appartenir qu'à une seule fiche. L'onglet « Comptes Discord » fait les mêmes liens en une fois.",
      },
      {
        name: "arriveeLe",
        label: "Arrivée le",
        type: "date",
        help: "Les semaines d'avant ne comptent pas dans l'obligation de présence, celle de l'arrivée non plus. Laissée vide, elle prend le jour où la fiche devient active : à sa création si « Actif » est coché, sinon le jour où vous le cochez. Le brouillon d'une candidature acceptée n'a donc pas d'arrivée tant qu'il n'est pas activé. Vidée sur une fiche déjà active, elle reste vide, et toutes les semaines passées sont jugées.",
      },
      {
        name: "essaiJusquAu",
        label: "Période d'essai jusqu'au",
        type: "date",
        help: `Le dernier jour de l'essai, inclus. Laissée vide quand la fiche entre dans le club (création avec « Actif » coché, ou activation), elle prend l'arrivée + ${DUREE_ESSAI_JOURS - 1} jours : ${DUREE_ESSAI_JOURS} jours d'essai, le jour d'arrivée compris (pas d'essai posé si l'arrivée saisie est assez ancienne pour qu'il soit déjà fini). Pour une fiche sans essai, enregistrez-la puis videz la date. Videz-la aussi quand l'essai est validé ; s'il ne l'est pas, choisissez le départ « Recalée ».`,
      },
      {
        name: "depart",
        label: "Départ",
        type: "select",
        options: [
          { value: "", label: "— Toujours membre —" },
          ...DEPARTS.map((d) => ({ value: d.id, label: d.libelle })),
        ],
        help: "Une fiche avec un départ est désactivée à l'enregistrement : elle quitte le site, l'espace membre et le suivi des présences, et rejoint la liste des départs.",
      },
      {
        name: "departLe",
        label: "Date du départ",
        type: "date",
        showIf: { field: "depart", value: DEPARTS.map((d) => d.id) },
        help: "Laissée vide : aujourd'hui.",
      },
      {
        name: "isActive",
        label: "Actif",
        type: "boolean",
        help: "Décochée, la fiche disparaît du site, de l'espace membre et du suivi des présences.",
      },
    ],
  },
  "galerie-categories": {
    key: "galerie-categories",
    label: "Galerie · Catégories",
    labelSingular: "Catégorie",
    table: galleryCategories,
    canCreate: true,
    slugFrom: "name",
    listColumns: [
      { name: "name", label: "Nom" },
      { name: "description", label: "Description" },
    ],
    fields: [
      { name: "name", label: "Nom", type: "text", required: true },
      { name: "description", label: "Description", type: "textarea" },
      { name: "sortOrder", label: "Ordre", type: "number" },
    ],
  },
  "galerie-items": {
    key: "galerie-items",
    label: "Galerie · Médias",
    labelSingular: "Média",
    table: galleryItems,
    canCreate: true,
    listColumns: [
      { name: "caption", label: "Légende" },
      { name: "type", label: "Type" },
      { name: "categoryId", label: "Catégorie (id)" },
      { name: "showOnHome", label: "Accueil" },
    ],
    fields: [
      { name: "categoryId", label: "ID de catégorie", type: "number", required: true },
      {
        name: "type",
        label: "Type",
        type: "select",
        options: [
          { value: "photo", label: "Photo" },
          { value: "video", label: "Vidéo" },
        ],
      },
      { name: "url", label: "Fichier", type: "image", uploadCategory: "gallery", required: true },
      {
        name: "thumbnailUrl",
        label: "Miniature (vidéo)",
        type: "image",
        uploadCategory: "gallery",
        showIf: { field: "type", value: "video" },
      },
      { name: "caption", label: "Légende", type: "text" },
      { name: "sortOrder", label: "Ordre", type: "number" },
      {
        name: "showOnHome",
        label: "Afficher sur l'accueil (max 3)",
        type: "boolean",
        help: "Cochez jusqu'à 3 photos : elles apparaîtront dans la section « images fortes » de l'accueil, triées par Ordre.",
      },
      { name: "isCollab", label: "Lié à une collaboration", type: "boolean", virtual: true },
      {
        name: "partnerId",
        label: "Partenaire associé",
        type: "select",
        dynamicOptions: "partners",
        showIf: { field: "isCollab", value: "true" },
      },
    ],
  },
  tenues: {
    key: "tenues",
    label: "Tenues",
    labelSingular: "Tenue",
    table: outfits,
    canCreate: true,
    listColumns: [
      { name: "name", label: "Nom" },
      { name: "horse", label: "Cheval" },
    ],
    fields: [
      { name: "name", label: "Nom", type: "text", required: true },
      { name: "description", label: "Description", type: "textarea" },
      {
        name: "colorsJson",
        label: "Couleurs",
        type: "text",
        help: 'Liste séparée par des virgules, ex. #FDFBF7, #C9A66B',
      },
      { name: "horse", label: "Cheval associé", type: "text" },
      { name: "imageUrl", label: "Image", type: "image", uploadCategory: "outfits" },
      { name: "sortOrder", label: "Ordre", type: "number" },
    ],
  },
  dictionnaire: {
    key: "dictionnaire",
    label: "Dictionnaire",
    labelSingular: "Figure",
    table: figures,
    canCreate: true,
    orderBy: "FIELD(level, 'debutant', 'intermediaire', 'avance'), sort_order, name",
    listColumns: [
      { name: "name", label: "Nom" },
      { name: "level", label: "Niveau" },
      { name: "kind", label: "Type" },
      { name: "isPublished", label: "Visible" },
    ],
    fields: [
      { name: "name", label: "Nom", type: "text", required: true },
      {
        name: "level",
        label: "Niveau",
        type: "select",
        required: true,
        // Pas de niveau présélectionné : « Débutant » d'office ouvrirait à TOUS une figure dont
        // on aurait oublié de choisir le niveau.
        options: [{ value: "", label: "— Choisir le niveau —" }, ...NIVEAUX.map((n) => ({ value: n.id, label: n.libelle }))],
        help: "Le niveau À PARTIR duquel on la voit : une figure Débutant est vue par tous, une figure Avancé par les seuls membres de ce niveau (et le staff).",
      },
      {
        name: "kind",
        label: "Type",
        type: "select",
        options: GENRES.map((g) => ({ value: g.id, label: g.libelle })),
        defaut: "figure",
        help: "Les « bases » (soins, lignes de la halle, installation…) s'affichent à part, avant les figures. Le Dictionnaire sert de référence aux membres : la grille des examens est le document du club, elle n'en dépend pas.",
      },
      {
        name: "description",
        label: "Description",
        type: "textarea",
        help: "Comment la réaliser, ce qu'on attend. Les retours à la ligne sont conservés.",
      },
      {
        name: "imageUrl",
        label: "Schéma ou image",
        type: "image",
        uploadCategory: "dictionnaire",
        help: "Attention : l'adresse d'une image n'est pas secrète. Elle ne se trouve pas sans le lien, mais quelqu'un qui l'a reçue la voit, connecté ou non.",
      },
      {
        name: "videoUrl",
        label: "Lien vers une vidéo",
        type: "text",
        help: "Facultatif. Une adresse complète, commençant par https://.",
      },
      { name: "sortOrder", label: "Ordre", type: "number", help: "Dans un niveau, les plus petits nombres d'abord." },
      {
        name: "isPublished",
        label: "Visible",
        type: "boolean",
        defaut: true,
        help: "Décochée, la figure disparaît du Dictionnaire sans être supprimée.",
      },
    ],
  },
  partenaires: {
    key: "partenaires",
    label: "Partenaires",
    labelSingular: "Partenaire",
    table: partners,
    canCreate: true,
    listColumns: [
      { name: "name", label: "Nom" },
      { name: "url", label: "Lien" },
    ],
    fields: [
      { name: "name", label: "Nom", type: "text", required: true },
      { name: "logoUrl", label: "Logo", type: "image", uploadCategory: "partners" },
      { name: "url", label: "Lien (URL)", type: "text" },
      { name: "description", label: "Description", type: "textarea" },
      {
        name: "members",
        label: "Membres concernés",
        type: "textarea",
        help: "Un membre par ligne. Affichés sous forme de liste sur la page de la collaboration.",
      },
      {
        name: "scheduleJson",
        label: "Emploi du temps de la collaboration",
        type: "schedule",
        help: "Renseignez l'activité prévue pour chaque jour. Laissez vide les jours sans activité.",
      },
      { name: "sortOrder", label: "Ordre", type: "number" },
    ],
  },
  faq: {
    key: "faq",
    label: "FAQ",
    labelSingular: "Question",
    table: faqEntries,
    canCreate: true,
    listColumns: [{ name: "question", label: "Question" }],
    fields: [
      { name: "question", label: "Question", type: "text", required: true },
      { name: "answer", label: "Réponse", type: "textarea", required: true },
      { name: "sortOrder", label: "Ordre", type: "number" },
    ],
  },
  "hall-of-fame": {
    key: "hall-of-fame",
    label: "Hall of Fame",
    labelSingular: "Entrée",
    table: hallOfFame,
    canCreate: true,
    listColumns: [
      { name: "title", label: "Titre" },
      { name: "year", label: "Année" },
    ],
    fields: [
      { name: "title", label: "Titre", type: "text", required: true },
      { name: "subtitle", label: "Sous-titre", type: "text" },
      { name: "body", label: "Description", type: "textarea" },
      { name: "imageUrl", label: "Image", type: "image", uploadCategory: "hall-of-fame" },
      { name: "year", label: "Année", type: "text" },
      { name: "sortOrder", label: "Ordre", type: "number" },
    ],
  },
  "livre-or": {
    key: "livre-or",
    label: "Livre d'Or",
    labelSingular: "Message",
    table: guestbookEntries,
    canCreate: false,
    listColumns: [
      { name: "author", label: "Auteur" },
      { name: "isPublished", label: "Publié" },
      { name: "createdAt", label: "Reçu le" },
    ],
    fields: [
      { name: "author", label: "Auteur", type: "text", required: true },
      { name: "message", label: "Message", type: "textarea", required: true },
      { name: "isPublished", label: "Publié (visible sur le site)", type: "boolean" },
    ],
  },
  recrutement: {
    key: "recrutement",
    label: "Candidatures",
    labelSingular: "Candidature",
    table: recruitmentApplications,
    canCreate: false,
    listColumns: [
      { name: "pseudo", label: "Pseudo" },
      { name: "status", label: "Statut" },
      { name: "createdAt", label: "Reçu le" },
    ],
    fields: [
      { name: "pseudo", label: "Pseudo", type: "text", required: true },
      { name: "discord", label: "Discord", type: "text" },
      { name: "message", label: "Message", type: "textarea" },
      {
        name: "status",
        label: "Statut",
        type: "select",
        options: [
          { value: "new", label: "Nouvelle" },
          { value: "read", label: "Lue" },
          { value: "accepted", label: "Acceptée" },
          { value: "rejected", label: "Refusée" },
        ],
      },
    ],
  },
};

export function getResource(key: string): ResourceDef | null {
  return RESOURCES[key] ?? null;
}

export const RESOURCE_NAV = Object.values(RESOURCES).map((r) => ({
  key: r.key,
  label: r.label,
}));
