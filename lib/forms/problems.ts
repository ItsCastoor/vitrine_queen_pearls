import {
  LIMITS,
  definitionSchema,
  typeHasOptions,
  type FormDefinition,
  type FormSection,
  type Question,
} from "./types";

/**
 * Ce qui empêche d'enregistrer un formulaire, dit avec sa place : quelle
 * section, quelle question. Le constructeur s'en sert pour ouvrir la section en
 * cause et y mettre le focus, au lieu de la phrase de zod que personne ne sait
 * rattacher à un champ. Le serveur reformule ses propres refus de la même façon
 * (`describeIssue`). Aucun import serveur ni React.
 */

export type ProblemCode =
  | "form_title"
  | "success_title"
  | "too_many_sections"
  | "section_title"
  | "section_empty"
  | "too_many_questions"
  | "question_label"
  | "options_missing"
  | "option_duplicate"
  | "too_many_options"
  | "condition_orphan"
  | "invalid";

export interface FormProblem {
  code: ProblemCode;
  message: string;
  sectionId?: string;
  questionId?: string;
}

/**
 * Le formulaire tel qu'on l'envoie : textes rognés, champs vides retirés,
 * options vides retirées, options oubliées sur un type qui n'en a pas retirées
 * aussi, conditions devenues sans objet retirées. L'ordre et les identifiants ne bougent pas.
 */
export function prepareDefinition(def: FormDefinition): FormDefinition {
  return {
    title: def.title.trim(),
    intro: def.intro.trim(),
    successTitle: def.successTitle.trim(),
    successMessage: def.successMessage.trim(),
    sections: def.sections.map((s): FormSection => {
      const description = s.description?.trim();
      return {
        id: s.id,
        title: s.title.trim(),
        ...(description ? { description } : {}),
        questions: s.questions.map((q): Question => {
          const help = q.help?.trim();
          return {
            id: q.id,
            label: q.label.trim(),
            type: q.type,
            ...(help ? { help } : {}),
            ...(q.required ? { required: true } : {}),
            ...(!q.required && q.requiredIf ? { requiredIf: q.requiredIf } : {}),
            ...(typeHasOptions(q.type)
              ? { options: (q.options ?? []).map((o) => o.trim()).filter((o) => o !== "") }
              : {}),
            ...(q.type === "checkbox" && q.requireAll ? { requireAll: true } : {}),
          };
        }),
      };
    }),
  };
}

/** Le premier problème d'un formulaire déjà préparé (`prepareDefinition`), ou `null`. */
export function findProblem(def: FormDefinition): FormProblem | null {
  if (def.title.trim() === "") {
    return { code: "form_title", message: "Le formulaire a besoin d'un titre." };
  }
  if (def.successTitle.trim() === "") {
    return { code: "success_title", message: "Le message de confirmation a besoin d'un titre." };
  }
  if (def.sections.length > LIMITS.sections) {
    return {
      code: "too_many_sections",
      message: `Un formulaire compte au plus ${LIMITS.sections} sections.`,
    };
  }

  const allIds = new Set(def.sections.flatMap((s) => s.questions.map((q) => q.id)));

  for (let i = 0; i < def.sections.length; i++) {
    const section = def.sections[i];
    const where = { sectionId: section.id };
    if (section.title.trim() === "") {
      return { code: "section_title", message: `La section ${i + 1} a besoin d'un titre.`, ...where };
    }
    if (section.questions.length === 0) {
      return {
        code: "section_empty",
        message: `La section ${i + 1} (« ${section.title} ») est vide : ajoutez une question ou supprimez-la.`,
        ...where,
      };
    }
    if (section.questions.length > LIMITS.questionsPerSection) {
      return {
        code: "too_many_questions",
        message: `Une section compte au plus ${LIMITS.questionsPerSection} questions (section ${i + 1}).`,
        ...where,
      };
    }

    for (let j = 0; j < section.questions.length; j++) {
      const q = section.questions[j];
      const place = { ...where, questionId: q.id };
      const name = `Section ${i + 1}, question ${j + 1}`;
      if (q.label.trim() === "") {
        return { code: "question_label", message: `${name} : le texte de la question est vide.`, ...place };
      }
      if (typeHasOptions(q.type)) {
        const options = q.options ?? [];
        if (options.length === 0) {
          return { code: "options_missing", message: `${name} : ajoutez au moins une option.`, ...place };
        }
        if (options.length > LIMITS.options) {
          return {
            code: "too_many_options",
            message: `${name} : au plus ${LIMITS.options} options.`,
            ...place,
          };
        }
        if (new Set(options).size !== options.length) {
          return { code: "option_duplicate", message: `${name} : deux options sont identiques.`, ...place };
        }
      }
      if (q.requiredIf && (q.requiredIf.field === q.id || !allIds.has(q.requiredIf.field))) {
        return {
          code: "condition_orphan",
          message: `${name} : la condition « obligatoire si… » vise une question qui n'existe pas.`,
          ...place,
        };
      }
    }
  }

  // Le reste (longueurs, identifiants en double) : ce que le serveur dirait.
  const parsed = definitionSchema.safeParse(def);
  if (!parsed.success) {
    return { code: "invalid", message: describeIssue(parsed.error.issues[0]) };
  }
  return null;
}

/** Une phrase lisible pour un refus de zod, avec le numéro de la section et de la question quand le chemin les donne. */
export function describeIssue(
  issue: { path: readonly PropertyKey[]; message: string } | undefined,
): string {
  if (!issue) return "Le formulaire est invalide.";
  const path = issue.path;
  if (path[0] === "sections" && typeof path[1] === "number") {
    const place =
      path[2] === "questions" && typeof path[3] === "number"
        ? `Section ${path[1] + 1}, question ${path[3] + 1}`
        : `Section ${path[1] + 1}`;
    return `${place} : ${issue.message}`;
  }
  return issue.message;
}
