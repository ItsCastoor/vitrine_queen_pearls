import { answerToText } from "./answers";
import { flattenQuestions, type FormDefinition } from "./types";

/**
 * Relecture d'une candidature : ses réponses, rangées selon le formulaire.
 *
 * Le formulaire a pu changer depuis l'envoi (question renommée, retirée). La
 * relecture reste donc fidèle de trois façons :
 *  1. les sections et libellés du formulaire courant, pour ce qui y est encore ;
 *  2. pour une réponse dont la question a disparu, le libellé de la version
 *     d'origine (les candidatures reçues avant toute modification s'affichent
 *     comme avant) ;
 *  3. à défaut, l'identifiant brut : aucune réponse n'est jamais cachée.
 */

export interface AnswerLine {
  id: string;
  label: string;
  value: string;
  /** Adresse d'une image jointe, quand la réponse en est une. */
  fileUrl?: string;
}

export interface AnswerGroup {
  id: string;
  title: string;
  lines: AnswerLine[];
}

export const FORMER_VERSION_GROUP_ID = "__ancienne_version";

export function buildAnswerView(
  current: Pick<FormDefinition, "sections">,
  original: Pick<FormDefinition, "sections">,
  answers: Record<string, unknown>,
): AnswerGroup[] {
  const groups: AnswerGroup[] = [];
  const known = new Set<string>();

  for (const section of current.sections) {
    const lines: AnswerLine[] = [];
    for (const q of section.questions) {
      known.add(q.id);
      const value = answers[q.id];
      if (q.type === "file") {
        // Une image jointe s'affiche en lien ; l'ancien format (simple nom de fichier) n'a rien d'utile à montrer.
        const url = typeof value === "string" && value.startsWith("/uploads/") ? value : null;
        if (url) lines.push({ id: q.id, label: q.label, value: url, fileUrl: url });
        continue;
      }
      lines.push({ id: q.id, label: q.label, value: answerToText(value) });
    }
    groups.push({ id: section.id, title: section.title, lines });
  }

  const originalLabels = new Map(flattenQuestions(original.sections).map((q) => [q.id, q.label]));
  const extras: AnswerLine[] = [];
  for (const [id, value] of Object.entries(answers)) {
    if (known.has(id) || id.startsWith("__")) continue;
    const text = answerToText(value);
    if (text === "") continue;
    const isFile = typeof value === "string" && value.startsWith("/uploads/");
    extras.push({
      id,
      label: originalLabels.get(id) ?? id,
      value: text,
      ...(isFile ? { fileUrl: text } : {}),
    });
  }
  if (extras.length > 0) {
    groups.push({
      id: FORMER_VERSION_GROUP_ID,
      title: "Réponses à des questions modifiées ou retirées depuis",
      lines: extras,
    });
  }
  return groups;
}
