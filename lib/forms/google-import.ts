import { LIMITS, type FormSection, type Question, type QuestionType } from "./types";

/**
 * Conversion d'un Google Forms public en sections et questions.
 *
 * Les pages publiques de Google Forms embarquent toutes leurs questions dans
 * une variable JavaScript, `FB_PUBLIC_LOAD_DATA_`, un grand tableau sans nom de
 * champs. C'est un format interne, pas une API : Google ne s'est engagé sur
 * rien, et le jour où il change, l'import échouera proprement plutôt que
 * d'inventer des questions — chaque niveau est lu de façon défensive.
 *
 * Repères dans le tableau (tels qu'observés et recoupés avec les bibliothèques
 * d'analyse existantes) :
 *   data[1][0]  description du formulaire     data[1][1]  la liste des éléments
 *   data[1][8]  titre du formulaire
 *   élément[1]  intitulé, [2] aide, [3] type, [4] les « widgets » (options, obligatoire)
 *
 * Types Google → types du site :
 *   0 réponse courte → short     1 paragraphe → para       2 choix multiples → radio
 *   3 liste déroulante → select  4 cases à cocher → checkbox
 *   5 échelle linéaire → radio (bornes générées)           9 date → date
 *   10 heure → short             13 import de fichier → file (images seulement)
 *   8 saut de section → nouvelle section
 * Le reste (grilles, images, vidéos) n'a pas d'équivalent et est signalé plutôt
 * qu'approximé.
 */

/**
 * Les seules adresses que le serveur appelle pour l'import (liste blanche
 * anti-SSRF). Le `/` final de chaque motif est essentiel : sans lui,
 * `docs.google.com.pirate.fr` ou `docs.google.com@pirate.fr` passeraient.
 * Une adresse d'arrivée (après redirections) doit être sous GOOGLE_FINAL_PREFIX.
 */
const ALLOWED_URLS = [/^https:\/\/docs\.google\.com\/forms\//, /^https:\/\/forms\.gle\//];
export const GOOGLE_FINAL_PREFIX = "https://docs.google.com/forms/";

export function isAllowedGoogleUrl(url: string): boolean {
  return ALLOWED_URLS.some((re) => re.test(url));
}

const TYPES_GOOGLE: Record<number, QuestionType> = {
  0: "short",
  1: "para",
  2: "radio",
  3: "select",
  4: "checkbox",
  9: "date",
  10: "short",
  13: "file",
};

const TYPE_TEXT_BLOCK = 6;
const TYPE_SECTION_BREAK = 8;
const TYPE_SCALE = 5;
const TYPES_UNSUPPORTED: Record<number, string> = {
  7: "grille",
  11: "image",
  12: "vidéo",
};

export interface GoogleImportResult {
  sections: FormSection[];
  title: string | null;
  /** Questions laissées de côté, avec la raison : à montrer, pas à taire. */
  skipped: string[];
  /** Questions importées mais adaptées (options coupées, fichier réduit aux images…). */
  adapted: string[];
}

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function short(label: string): string {
  return `« ${label.slice(0, 60)} »`;
}

export function parseGoogleForm(html: string, idTag: string): GoogleImportResult {
  const marker = html.indexOf("FB_PUBLIC_LOAD_DATA_");
  if (marker < 0) throw new Error("Ce lien ne mène pas à un formulaire Google public.");
  const start = html.indexOf("=", marker) + 1;
  const end = html.indexOf(";</script>", start);
  if (start <= 0 || end < 0) {
    throw new Error("Formulaire illisible : Google a changé le format de ses pages.");
  }

  let data: unknown;
  try {
    data = JSON.parse(html.slice(start, end).trim());
  } catch {
    throw new Error("Formulaire illisible : Google a changé le format de ses pages.");
  }

  const body = Array.isArray(data) ? (data as unknown[])[1] : null;
  const elements = Array.isArray(body) ? (body as unknown[])[1] : null;
  if (!Array.isArray(elements)) throw new Error("Aucune question trouvée dans ce formulaire.");

  const formTitle = text(Array.isArray(body) ? (body as unknown[])[8] : "") || null;
  const formDescription = text(Array.isArray(body) ? (body as unknown[])[0] : "");

  const sections: FormSection[] = [];
  const skipped: string[] = [];
  const adapted: string[] = [];
  let counter = 0;
  let sectionCounter = 0;

  const newSection = (title: string, description?: string): FormSection => {
    sectionCounter += 1;
    return {
      id: `g${idTag}_s${sectionCounter}`,
      title: title.slice(0, LIMITS.sectionTitle) || `Section ${sectionCounter}`,
      ...(description ? { description: description.slice(0, LIMITS.sectionDescription) } : {}),
      questions: [],
    };
  };

  let current = newSection(formTitle ?? "Informations", formDescription);
  const closeSection = () => {
    if (current.questions.length > 0) sections.push(current);
  };

  for (const rawElement of elements) {
    if (!Array.isArray(rawElement)) continue;
    const element = rawElement as unknown[];
    const label = text(element[1]);
    const type = typeof element[3] === "number" ? (element[3] as number) : -1;

    if (type === TYPE_SECTION_BREAK) {
      closeSection();
      current = newSection(label, text(element[2]));
      continue;
    }

    // Un bloc « titre et description » (type 6) n'est pas une question : ses consignes
    // rejoignent la description de la section plutôt que de se perdre.
    if (type === TYPE_TEXT_BLOCK) {
      const info = [label, text(element[2])].filter(Boolean).join("\n");
      if (info) {
        const merged = [current.description, info].filter(Boolean).join("\n\n");
        if (merged.length > LIMITS.sectionDescription) {
          adapted.push(`Texte d'information ${short(label || info)} : coupé pour tenir dans la description de la section`);
        }
        current.description = merged.slice(0, LIMITS.sectionDescription);
      }
      continue;
    }

    // Un élément décoratif sans intitulé.
    if (!label) continue;

    if (type in TYPES_UNSUPPORTED) {
      skipped.push(`${short(label)} (${TYPES_UNSUPPORTED[type]})`);
      continue;
    }

    const widgets = Array.isArray(element[4]) ? (element[4] as unknown[]) : [];
    const widget = Array.isArray(widgets[0]) ? (widgets[0] as unknown[]) : [];
    const required = widget[2] === 1;

    let questionType: QuestionType | undefined = TYPES_GOOGLE[type];
    let options: string[] | undefined;

    const readOptions = (): string[] => {
      const rawOptions = Array.isArray(widget[1]) ? (widget[1] as unknown[]) : [];
      return rawOptions
        .map((o) => text(Array.isArray(o) ? (o as unknown[])[0] : ""))
        .filter(Boolean)
        .map((o) => o.slice(0, LIMITS.option));
    };

    if (type === TYPE_SCALE) {
      questionType = "radio";
      options = readOptions();
      if (options.length === 0) options = ["1", "2", "3", "4", "5"];
    } else if (questionType === "radio" || questionType === "select" || questionType === "checkbox") {
      options = readOptions();
      if (options.length === 0) {
        skipped.push(`${short(label)} (options illisibles)`);
        continue;
      }
    }

    if (!questionType) {
      skipped.push(`${short(label)} (type non pris en charge)`);
      continue;
    }

    if (options && options.length > LIMITS.options) {
      adapted.push(`${short(label)} : ${options.length} options, seules les ${LIMITS.options} premières sont gardées`);
      options = options.slice(0, LIMITS.options);
    }
    if (questionType === "file") {
      adapted.push(`${short(label)} : importée comme image (seules les images sont acceptées)`);
    }

    if (current.questions.length >= LIMITS.questionsPerSection) {
      // Plutôt que de perdre la suite, on ouvre une section de continuation.
      closeSection();
      current = newSection(`${current.title} (suite)`);
    }

    counter += 1;
    const help = text(element[2]);
    const question: Question = {
      id: `g${idTag}_q${counter}`,
      label: label.slice(0, LIMITS.label),
      type: questionType,
      ...(help ? { help: help.slice(0, LIMITS.help) } : {}),
      ...(required ? { required: true } : {}),
      ...(options ? { options } : {}),
    };
    current.questions.push(question);
  }
  closeSection();

  if (sections.length === 0) throw new Error("Aucune question exploitable dans ce formulaire.");
  if (sections.length > LIMITS.sections) {
    adapted.push(
      `Le formulaire compte ${sections.length} sections : seules les ${LIMITS.sections} premières sont gardées`,
    );
  }
  return { sections: sections.slice(0, LIMITS.sections), title: formTitle, skipped, adapted };
}
