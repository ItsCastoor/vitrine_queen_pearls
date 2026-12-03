import {
  LIMITS,
  flattenQuestions,
  isQuestionRequired,
  type FormDefinition,
  type Question,
} from "./types";

/**
 * Contrôle des réponses d'un candidat contre les questions d'un formulaire.
 *
 * Une seule règle pour le navigateur (le formulaire public vérifie chaque
 * étape avant de passer à la suivante) et pour le serveur (les Server Actions
 * refont le contrôle : le navigateur ne fait jamais foi). Aucun import serveur.
 */

export type AnswerValue = string | string[];
export type Answers = Record<string, AnswerValue>;

export interface QuestionCheck {
  /** Phrase prête à afficher sous la question. */
  error?: string;
  /** Réponse nettoyée (texte rogné, cases dédoublonnées). Absente pour un fichier. */
  value?: AnswerValue;
}

const NUMBER_RE = /^-?\d+([.,]\d+)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

/**
 * Contrôle la réponse à une question.
 * `hasFile` : pour une question de type fichier, un fichier a-t-il été choisi.
 */
export function checkQuestion(
  q: Question,
  raw: unknown,
  all: Record<string, AnswerValue | undefined>,
  hasFile = false,
): QuestionCheck {
  const required = isQuestionRequired(q, all);

  if (q.type === "file") {
    return required && !hasFile ? { error: "Ce fichier est obligatoire." } : {};
  }

  if (q.type === "checkbox") {
    const options = q.options ?? [];
    const list = raw === undefined || raw === null ? [] : raw;
    if (!Array.isArray(list) || list.length > options.length) return { error: "Réponse invalide." };
    const values: string[] = [];
    for (const v of list) {
      if (typeof v !== "string" || !options.includes(v)) return { error: "Réponse invalide." };
      if (!values.includes(v)) values.push(v);
    }
    if (required) {
      if (q.requireAll) {
        if (values.length < options.length) return { error: "Merci de cocher toutes les cases." };
      } else if (values.length === 0) {
        return { error: "Merci de sélectionner au moins une option." };
      }
    }
    return { value: values };
  }

  if (raw !== undefined && raw !== null && typeof raw !== "string") {
    return { error: "Réponse invalide." };
  }
  const text = typeof raw === "string" ? raw.trim() : "";

  if (text === "") {
    return required ? { error: "Cette réponse est obligatoire." } : { value: "" };
  }

  switch (q.type) {
    case "short":
      if (text.length > LIMITS.answerShort) {
        return { error: `Réponse trop longue (${LIMITS.answerShort} caractères maximum).` };
      }
      break;
    case "para":
      if (text.length > LIMITS.answerPara) {
        return { error: `Réponse trop longue (${LIMITS.answerPara} caractères maximum).` };
      }
      break;
    case "radio":
    case "select":
      if (!(q.options ?? []).includes(text)) return { error: "Réponse invalide." };
      break;
    case "date":
      if (!isValidDate(text)) return { error: "Date invalide." };
      break;
    case "number":
      if (text.length > LIMITS.answerNumber || !NUMBER_RE.test(text)) {
        return { error: "Nombre invalide." };
      }
      break;
  }
  return { value: text };
}

export type AnswersResult =
  | { ok: true; answers: Answers }
  | { ok: false; error: string; fieldErrors: Record<string, string> };

/**
 * Contrôle un jeu de réponses complet contre un formulaire.
 *
 * - Les réponses à des questions qui n'existent pas sont écartées.
 * - Une question facultative laissée vide reçoit sa valeur vide.
 * - `uploaded` : identifiants des questions « fichier » pour lesquelles un fichier
 *   est joint ; ces réponses ne sont pas dans `answers` (l'appelant y met l'adresse
 *   du fichier une fois enregistré).
 */
export function sanitizeAnswers(
  definition: Pick<FormDefinition, "sections">,
  raw: unknown,
  uploaded: ReadonlySet<string> = new Set(),
): AnswersResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Données du formulaire illisibles.", fieldErrors: {} };
  }
  const input = raw as Record<string, AnswerValue | undefined>;
  const answers: Answers = {};
  const fieldErrors: Record<string, string> = {};
  let firstError: string | null = null;

  for (const q of flattenQuestions(definition.sections)) {
    const result = checkQuestion(q, input[q.id], input, uploaded.has(q.id));
    if (result.error) {
      fieldErrors[q.id] = result.error;
      firstError ??= `« ${q.label.split("\n")[0]} » : ${result.error}`;
      continue;
    }
    if (result.value !== undefined) answers[q.id] = result.value;
  }

  if (firstError) return { ok: false, error: firstError, fieldErrors };
  if (JSON.stringify(answers).length > LIMITS.answersTotal) {
    return { ok: false, error: "Les réponses sont trop longues.", fieldErrors: {} };
  }
  return { ok: true, answers };
}

/** Texte lisible d'une réponse (listes jointes par des virgules). */
export function answerToText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.filter((v) => typeof v === "string").join(", ");
  return "";
}
