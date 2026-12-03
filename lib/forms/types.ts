import { z } from "zod";

/**
 * Modèle commun des formulaires dynamiques (candidature membre, candidature
 * instructrice, demande de partenariat).
 *
 * Aucun import serveur ici : le navigateur (constructeur admin, formulaire
 * public) s'en sert aussi, ce qui garantit qu'une règle est la même des deux
 * côtés.
 *
 * Un formulaire est un document JSON `{ title, intro, successTitle,
 * successMessage, sections: [{ questions: [...] }] }`. Les réponses d'un
 * candidat sont un objet JSON `{ idDeLaQuestion: réponse }`.
 */

/** short = réponse courte, para = paragraphe, radio = choix unique affiché, select = liste déroulante. */
export const QUESTION_TYPES = [
  "short",
  "para",
  "radio",
  "select",
  "checkbox",
  "date",
  "number",
  "file",
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  short: "Réponse courte",
  para: "Paragraphe",
  radio: "Choix unique",
  select: "Liste déroulante",
  checkbox: "Cases à cocher",
  date: "Date",
  number: "Nombre",
  file: "Image",
};

/** Les types dont les options font partie de la question. */
export function typeHasOptions(type: QuestionType): boolean {
  return type === "radio" || type === "select" || type === "checkbox";
}

/** Limites d'un formulaire et des réponses. Source unique : schémas, constructeur et contrôle des réponses les lisent ici. */
export const LIMITS = {
  sections: 12,
  questionsPerSection: 25,
  options: 20,
  id: 64,
  formTitle: 150,
  intro: 1000,
  successTitle: 150,
  successMessage: 1000,
  sectionTitle: 150,
  sectionDescription: 500,
  label: 500,
  help: 500,
  option: 200,
  /** Réponse courte / paragraphe / nombre. */
  answerShort: 500,
  answerPara: 3000,
  answerNumber: 20,
  /** Taille maximale des réponses sérialisées (la colonne `answers` est un TEXT de 64 Ko). */
  answersTotal: 60_000,
} as const;

const RESERVED_IDS = new Set(["payload", "formId"]);

const idSchema = z
  .string()
  .min(1)
  .max(LIMITS.id)
  .regex(/^[A-Za-z0-9_-]+$/, "Identifiant invalide");

export const questionSchema = z
  .object({
    id: idSchema,
    label: z.string().trim().min(1, "Question requise").max(LIMITS.label),
    help: z.string().trim().max(LIMITS.help).optional(),
    type: z.enum(QUESTION_TYPES),
    required: z.boolean().optional(),
    /** Rend la question obligatoire seulement si une autre question a une de ces valeurs. */
    requiredIf: z
      .object({
        field: idSchema,
        value: z.union([
          z.string().max(LIMITS.option),
          z.array(z.string().max(LIMITS.option)).min(1).max(LIMITS.options),
        ]),
      })
      .optional(),
    options: z.array(z.string().trim().min(1).max(LIMITS.option)).max(LIMITS.options).optional(),
    /** Cases à cocher : impose que toutes les options soient cochées. */
    requireAll: z.boolean().optional(),
  })
  .superRefine((q, ctx) => {
    if (typeHasOptions(q.type) && (!q.options || q.options.length === 0)) {
      ctx.addIssue({ code: "custom", path: ["options"], message: "Au moins une option est requise" });
    }
  });

export type Question = z.infer<typeof questionSchema>;

export const sectionSchema = z.object({
  id: idSchema,
  title: z.string().trim().min(1, "Titre de section requis").max(LIMITS.sectionTitle),
  description: z.string().trim().max(LIMITS.sectionDescription).optional(),
  questions: z
    .array(questionSchema)
    .min(1, "Au moins une question par section")
    .max(LIMITS.questionsPerSection),
});

export type FormSection = z.infer<typeof sectionSchema>;

export const definitionSchema = z
  .object({
    title: z.string().trim().min(1, "Titre du formulaire requis").max(LIMITS.formTitle),
    intro: z.string().trim().max(LIMITS.intro),
    successTitle: z.string().trim().min(1, "Titre de confirmation requis").max(LIMITS.successTitle),
    successMessage: z.string().trim().max(LIMITS.successMessage),
    sections: z.array(sectionSchema).min(1, "Au moins une section").max(LIMITS.sections),
  })
  .superRefine((def, ctx) => {
    const sectionIds = new Set<string>();
    const questionIds = new Set<string>();
    for (const section of def.sections) {
      if (sectionIds.has(section.id)) {
        ctx.addIssue({ code: "custom", message: `Section en double : ${section.id}` });
      }
      sectionIds.add(section.id);
      for (const q of section.questions) {
        if (questionIds.has(q.id)) {
          ctx.addIssue({ code: "custom", message: `Question en double : ${q.id}` });
        }
        // Les champs `payload` et `formId` portent l'envoi, `__…` est réservé aux métadonnées des réponses.
        if (RESERVED_IDS.has(q.id) || q.id.startsWith("__")) {
          ctx.addIssue({ code: "custom", message: `Identifiant réservé : ${q.id}` });
        }
        questionIds.add(q.id);
      }
    }
    for (const q of def.sections.flatMap((s) => s.questions)) {
      if (q.requiredIf && (q.requiredIf.field === q.id || !questionIds.has(q.requiredIf.field))) {
        ctx.addIssue({
          code: "custom",
          message: `La condition de « ${q.label} » renvoie à une question qui n'existe pas.`,
        });
      }
    }
  });

export type FormDefinition = z.infer<typeof definitionSchema>;

/** Lit un document de formulaire (texte JSON ou objet) ; `null` s'il est illisible ou hors du cadre. */
export function parseDefinition(raw: unknown): FormDefinition | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const parsed = definitionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function flattenQuestions(sections: FormSection[]): Question[] {
  return sections.flatMap((s) => s.questions);
}

/**
 * La question est-elle obligatoire, compte tenu des réponses déjà données ?
 * `required` toujours ; `requiredIf` quand la question visée a l'une des valeurs.
 */
export function isQuestionRequired(
  question: Question,
  answers: Record<string, string | string[] | undefined>,
): boolean {
  if (question.required) return true;
  if (!question.requiredIf) return false;
  const current = answers[question.requiredIf.field];
  const expected = question.requiredIf.value;
  if (Array.isArray(expected)) {
    return Array.isArray(current)
      ? expected.some((v) => current.includes(v))
      : typeof current === "string" && expected.includes(current);
  }
  return Array.isArray(current) ? current.includes(expected) : current === expected;
}
