import type { ModuleKey } from "@/lib/auth/permissions";
import type { FormDefinition } from "./types";
import { MEMBER_FORM, MEMBER_FORM_INTRO } from "@/lib/recruitment/member-form";
import { STAFF_FORMS } from "@/lib/recruitment/staff-forms";
import { PARTNERSHIP_FORM, PARTNERSHIP_FORM_INTRO } from "@/lib/partnership/partnership-form";

/**
 * Les formulaires du site qui s'éditent depuis l'admin.
 *
 * Pour chacun : sa version d'origine (le formulaire tel qu'il a toujours été,
 * conservé dans le code), le module de permission qui donne le droit de le
 * modifier, et les questions « reliées ».
 *
 * Une question reliée alimente autre chose que la liste des réponses : la
 * fiche de candidature (pseudo, Discord, âge), la notification Discord, le logo
 * du partenaire, la fiche équipe créée à l'acceptation. Son libellé, son aide,
 * son caractère obligatoire et ses options se modifient, mais elle ne se
 * supprime pas et ne change pas de type : l'admin ne casserait pas la fiche sans
 * s'en rendre compte.
 *
 * Aucun import serveur : le constructeur (navigateur) lit aussi ce fichier.
 */

export const FORM_KEYS = [
  "member",
  "staff_dressage",
  "staff_saut",
  "staff_western",
  "partnership",
] as const;
export type FormKey = (typeof FORM_KEYS)[number];

export interface FormMeta {
  key: FormKey;
  label: string;
  group: "Recrutement" | "Partenariats";
  /** Où le formulaire est montré au public. */
  publicPath: string;
  /** Module qui donne le droit de modifier ce formulaire. */
  permission: ModuleKey;
  /** Version d'origine : ce qui s'affiche tant que l'admin n'a rien enregistré. */
  defaults: FormDefinition;
  lockedQuestionIds: readonly string[];
  /** Dossier de /public/uploads qui reçoit les images jointes. */
  uploadCategory: "partners" | "misc";
}

const SUCCESS_TITLE_APPLICATION = "Candidature envoyée 🤍";

const MEMBER_DEFAULTS: FormDefinition = {
  title: MEMBER_FORM_INTRO.title,
  intro: "Réponds avec sérieux et sincérité — la sélection est renforcée.",
  successTitle: SUCCESS_TITLE_APPLICATION,
  successMessage:
    "Merci pour ta candidature aux Queen Pearls. Le staff l'étudiera avec soin et reviendra vers toi sur Discord.",
  sections: MEMBER_FORM,
};

const PARTNERSHIP_DEFAULTS: FormDefinition = {
  title: PARTNERSHIP_FORM_INTRO.title,
  intro:
    "Nous croyons que chaque rencontre entre clubs est une occasion de créer de beaux souvenirs. Remplissez ce formulaire pour nous proposer une collaboration — chaque proposition est étudiée avec attention. 🤍",
  successTitle: "Proposition envoyée 🤍",
  successMessage:
    "Merci pour votre proposition ! Votre demande sera étudiée avec attention par l'équipe des Queen Pearls. À bientôt pour écrire un nouveau souvenir ensemble.",
  sections: PARTNERSHIP_FORM,
};

const STAFF_LOCKED = ["pseudo_sso", "discord", "age", "pourquoi_instructrice"] as const;

const MEMBER_META: FormMeta = {
  key: "member",
  label: "Candidature membre",
  group: "Recrutement",
  publicPath: "/recrutement",
  permission: "recrutement",
  defaults: MEMBER_DEFAULTS,
  lockedQuestionIds: ["sso_pseudo", "discord_pseudo", "age", "motivation"],
  uploadCategory: "misc",
};

const PARTNERSHIP_META: FormMeta = {
  key: "partnership",
  label: "Demande de partenariat",
  group: "Partenariats",
  publicPath: "/partenaires",
  permission: "partenaires",
  defaults: PARTNERSHIP_DEFAULTS,
  lockedQuestionIds: [
    "club_nom",
    "serveur",
    "responsable",
    "moyen_contact",
    "lien_reseaux",
    "pourquoi",
    "club_logo",
  ],
  uploadCategory: "partners",
};

const STAFF_METAS: FormMeta[] = STAFF_FORMS.map((form) => ({
  key: form.id as FormKey,
  label: `Instructrice · ${form.discipline}`,
  group: "Recrutement",
  publicPath: "/equipe",
  permission: "recrutement",
  defaults: {
    title: form.title,
    intro: form.intro,
    successTitle: SUCCESS_TITLE_APPLICATION,
    successMessage: form.successMessage,
    sections: form.sections,
  },
  lockedQuestionIds: STAFF_LOCKED,
  uploadCategory: "misc",
}));

export const FORM_REGISTRY = Object.fromEntries(
  [MEMBER_META, ...STAFF_METAS, PARTNERSHIP_META].map((meta) => [meta.key, meta]),
) as Record<FormKey, FormMeta>;

// Garde : FORM_KEYS (liste écrite) et STAFF_FORMS (disciplines) doivent rester d'accord.
for (const key of FORM_KEYS) {
  if (!FORM_REGISTRY[key]) {
    throw new Error(`lib/forms/registry.ts : aucun formulaire défini pour « ${key} » (STAFF_FORMS et FORM_KEYS divergent).`);
  }
}

export function isFormKey(value: unknown): value is FormKey {
  return typeof value === "string" && (FORM_KEYS as readonly string[]).includes(value);
}

export function getFormMeta(key: string): FormMeta | null {
  return isFormKey(key) ? FORM_REGISTRY[key] : null;
}

/**
 * Les questions reliées que `definition` ne contient plus (ou dont le type a changé),
 * par rapport à la version d'origine de `key`. Vide quand tout est en place.
 */
export function missingLockedQuestions(key: FormKey, definition: FormDefinition): string[] {
  const meta = FORM_REGISTRY[key];
  const current = new Map(definition.sections.flatMap((s) => s.questions).map((q) => [q.id, q]));
  const original = new Map(meta.defaults.sections.flatMap((s) => s.questions).map((q) => [q.id, q]));
  const problems: string[] = [];
  for (const id of meta.lockedQuestionIds) {
    const expected = original.get(id);
    const found = current.get(id);
    if (!found) problems.push(expected?.label ?? id);
    else if (expected && found.type !== expected.type) problems.push(expected.label);
  }
  return problems;
}
