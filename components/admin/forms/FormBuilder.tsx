"use client";

import { useEffect, useEffectEvent, useState, useTransition } from "react";
import Link from "next/link";
import {
  LIMITS,
  flattenQuestions,
  typeHasOptions,
  type FormDefinition,
  type FormSection,
  type Question,
} from "@/lib/forms/types";
import { findProblem, prepareDefinition, type FormProblem } from "@/lib/forms/problems";
import type { FormSource } from "@/lib/forms/store";
import { RecruitmentWizard } from "@/components/recruitment/RecruitmentWizard";
import {
  resetFormAction,
  saveFormAction,
} from "@/app/admin/(panel)/formulaires/[key]/actions";
import { QuestionEditor, fbId, inputClass, type ConditionTarget } from "./QuestionEditor";

function uid(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

type Problem = FormProblem & { token: number };
type Notice = { type: "ok" | "error"; text: string };

// ── Cohérence des conditions « obligatoire seulement si… » ──────────────────

/** Retire les conditions qui visent une question supprimée. */
function dropConditionsOn(sections: FormSection[], removedIds: Set<string>): FormSection[] {
  return sections.map((s) => ({
    ...s,
    questions: s.questions.map((q) =>
      q.requiredIf && removedIds.has(q.requiredIf.field) ? { ...q, requiredIf: undefined } : q,
    ),
  }));
}

/**
 * Quand les options d'une question changent, les conditions qui s'y réfèrent
 * suivent : une option renommée garde sa condition (même rang), une option
 * retirée la quitte, et une condition sans plus aucune valeur disparaît.
 */
function syncConditions(
  sections: FormSection[],
  questionId: string,
  oldOptions: string[],
  newOptions: string[],
): FormSection[] {
  return sections.map((s) => ({
    ...s,
    questions: s.questions.map((q) => {
      if (!q.requiredIf || q.requiredIf.field !== questionId) return q;
      const values = Array.isArray(q.requiredIf.value) ? q.requiredIf.value : [q.requiredIf.value];
      const next = values
        .map((v) => {
          const at = oldOptions.indexOf(v);
          if (at < 0) return v;
          if (newOptions.length === oldOptions.length) return newOptions[at];
          return newOptions.includes(v) ? v : "";
        })
        .filter((v) => v !== "");
      if (next.length === 0) return { ...q, requiredIf: undefined };
      return { ...q, requiredIf: { field: questionId, value: next.length === 1 ? next[0] : next } };
    }),
  }));
}

// ── Constructeur ────────────────────────────────────────────────────────────

export function FormBuilder({
  formKey,
  publicPath,
  initial,
  original,
  initialSource,
  initialUpdatedLabel,
  lockedIds,
  tableReady,
}: {
  formKey: string;
  publicPath: string;
  initial: FormDefinition;
  /** Version d'origine du code : celle que « Revenir à la version d'origine » rétablit. */
  original: FormDefinition;
  initialSource: FormSource;
  initialUpdatedLabel: string | null;
  lockedIds: string[];
  tableReady: boolean;
}) {
  const locked = new Set(lockedIds);

  const [def, setDef] = useState<FormDefinition>(initial);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(prepareDefinition(initial)));
  const [source, setSource] = useState<FormSource>(initialSource);
  const [updatedLabel, setUpdatedLabel] = useState(initialUpdatedLabel);
  const [sectionIndex, setSectionIndex] = useState(0);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, startSaving] = useTransition();
  const [previewKey, setPreviewKey] = useState<number | null>(null);

  const [importUrl, setImportUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotes, setImportNotes] = useState<{ skipped: string[]; adapted: string[] } | null>(null);

  const dirty = JSON.stringify(prepareDefinition(def)) !== savedJson;

  // Fermer l'onglet avec des modifications non enregistrées : le navigateur demande confirmation.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Un problème signalé : le focus va à l'endroit du défaut (la section en cause est déjà ouverte).
  const focusProblem = useEffectEvent(() => {
    if (!problem) return;
    let id: string = fbId.general;
    if (problem.code === "form_title") id = fbId.formTitle;
    else if (problem.code === "success_title") id = fbId.successTitle;
    else if (problem.questionId) {
      id =
        problem.code === "options_missing" ||
        problem.code === "option_duplicate" ||
        problem.code === "too_many_options"
          ? fbId.questionOptions(problem.questionId)
          : fbId.questionLabel(problem.questionId);
    } else if (problem.sectionId) {
      id =
        problem.code === "section_empty" || problem.code === "too_many_questions"
          ? fbId.sectionAdd(problem.sectionId)
          : fbId.sectionTitle(problem.sectionId);
    }
    document.getElementById(id)?.focus();
  });
  const problemToken = problem?.token;
  useEffect(() => {
    if (problemToken !== undefined) focusProblem();
  }, [problemToken]);

  function showProblem(found: FormProblem) {
    if (found.sectionId) {
      const at = def.sections.findIndex((s) => s.id === found.sectionId);
      if (at >= 0) setSectionIndex(at);
    }
    setProblem({ ...found, token: Date.now() });
    setNotice(null);
  }

  // ── Édition ───────────────────────────────────────────────────────────────

  const currentIndex = Math.min(sectionIndex, Math.max(0, def.sections.length - 1));
  const section = def.sections[currentIndex];

  function patchMeta(patch: Partial<Pick<FormDefinition, "title" | "intro" | "successTitle" | "successMessage">>) {
    setDef((d) => ({ ...d, ...patch }));
  }

  function patchSection(id: string, patch: Partial<FormSection>) {
    setDef((d) => ({ ...d, sections: d.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  }

  function addSection() {
    const created: FormSection = {
      id: uid("s"),
      title: `Section ${def.sections.length + 1}`,
      questions: [],
    };
    setDef((d) => ({ ...d, sections: [...d.sections, created] }));
    setSectionIndex(def.sections.length);
  }

  function removeSection(index: number) {
    const target = def.sections[index];
    if (!target || target.questions.some((q) => locked.has(q.id))) return;
    const removed = new Set(target.questions.map((q) => q.id));
    setDef((d) => ({
      ...d,
      sections: dropConditionsOn(
        d.sections.filter((_, i) => i !== index),
        removed,
      ),
    }));
    setSectionIndex((c) => Math.max(0, Math.min(c, def.sections.length - 2)));
  }

  function moveSection(index: number, dir: -1 | 1) {
    const next = index + dir;
    if (next < 0 || next >= def.sections.length) return;
    setDef((d) => {
      const copy = [...d.sections];
      [copy[index], copy[next]] = [copy[next], copy[index]];
      return { ...d, sections: copy };
    });
    setSectionIndex(next); // l'affichage suit la section déplacée
  }

  function addQuestion(sectionId: string) {
    const created: Question = { id: uid("q"), label: "", type: "short" };
    setDef((d) => ({
      ...d,
      sections: d.sections.map((s) =>
        s.id === sectionId ? { ...s, questions: [...s.questions, created] } : s,
      ),
    }));
  }

  function removeQuestion(sectionId: string, questionId: string) {
    if (locked.has(questionId)) return;
    setDef((d) => ({
      ...d,
      sections: dropConditionsOn(
        d.sections.map((s) =>
          s.id === sectionId ? { ...s, questions: s.questions.filter((q) => q.id !== questionId) } : s,
        ),
        new Set([questionId]),
      ),
    }));
  }

  function moveQuestion(sectionId: string, index: number, dir: -1 | 1) {
    setDef((d) => ({
      ...d,
      sections: d.sections.map((s) => {
        const next = index + dir;
        if (s.id !== sectionId || next < 0 || next >= s.questions.length) return s;
        const copy = [...s.questions];
        [copy[index], copy[next]] = [copy[next], copy[index]];
        return { ...s, questions: copy };
      }),
    }));
  }

  function updateQuestion(sectionId: string, questionId: string, patch: Partial<Question>) {
    setDef((d) => {
      const before = flattenQuestions(d.sections).find((q) => q.id === questionId);
      let sections = d.sections.map((s) =>
        s.id === sectionId
          ? { ...s, questions: s.questions.map((q) => (q.id === questionId ? { ...q, ...patch } : q)) }
          : s,
      );
      if (before) {
        const changedType = patch.type !== undefined && patch.type !== before.type;
        if (changedType && !typeHasOptions(patch.type!)) {
          sections = dropConditionsOn(sections, new Set([questionId]));
        } else if (patch.options !== undefined) {
          sections = syncConditions(sections, questionId, before.options ?? [], patch.options);
        }
      }
      return { ...d, sections };
    });
  }

  // ── Import Google Forms ───────────────────────────────────────────────────

  async function importGoogle() {
    const url = importUrl.trim();
    if (!url) return;
    setImporting(true);
    setImportError(null);
    setImportNotes(null);
    try {
      const res = await fetch("/api/admin/forms/import-google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setImportError(data?.error ?? "Import impossible.");
        return;
      }
      const incoming: FormSection[] = data.sections ?? [];
      if (def.sections.length + incoming.length > LIMITS.sections) {
        setImportError(
          `Import impossible : le formulaire compterait plus de ${LIMITS.sections} sections. Supprimez-en quelques-unes d'abord.`,
        );
        return;
      }
      setDef((d) => ({ ...d, sections: [...d.sections, ...incoming] }));
      setSectionIndex(def.sections.length);
      setImportUrl("");
      setImportNotes({ skipped: data.skipped ?? [], adapted: data.adapted ?? [] });
    } catch {
      setImportError("Réseau indisponible.");
    } finally {
      setImporting(false);
    }
  }

  // ── Enregistrer / rétablir ────────────────────────────────────────────────

  function save() {
    setNotice(null);
    const prepared = prepareDefinition(def);
    const found = findProblem(prepared);
    if (found) {
      showProblem(found);
      return;
    }
    setProblem(null);
    startSaving(async () => {
      const result = await saveFormAction(formKey, prepared);
      if (result.ok) {
        setDef(prepared);
        setSavedJson(JSON.stringify(prepared));
        setSource("database");
        setUpdatedLabel("à l'instant");
        setNotice({ type: "ok", text: "Formulaire enregistré : il est en ligne." });
      } else {
        setNotice({ type: "error", text: result.error });
      }
    });
  }

  function discard() {
    if (!confirm("Annuler toutes vos modifications non enregistrées ?")) return;
    setDef(JSON.parse(savedJson) as FormDefinition);
    setProblem(null);
    setNotice(null);
  }

  function reset() {
    if (
      !confirm(
        "Revenir à la version d'origine de ce formulaire ?\n\nVos modifications enregistrées seront perdues. Les candidatures déjà reçues ne sont pas touchées.",
      )
    ) {
      return;
    }
    startSaving(async () => {
      const result = await resetFormAction(formKey);
      if (result.ok) {
        const fresh = structuredClone(original);
        setDef(fresh);
        setSavedJson(JSON.stringify(prepareDefinition(fresh)));
        setSource("default");
        setUpdatedLabel(null);
        setSectionIndex(0);
        setProblem(null);
        setNotice({ type: "ok", text: "Version d'origine rétablie." });
      } else {
        setNotice({ type: "error", text: result.error });
      }
    });
  }

  function openPreview() {
    const found = findProblem(prepareDefinition(def));
    if (found) {
      showProblem(found);
      return;
    }
    setProblem(null);
    setPreviewKey(Date.now());
  }

  // ── Rendu ─────────────────────────────────────────────────────────────────

  const problemOnSection = !!problem && !!section && problem.sectionId === section.id;
  const problemOnTitle = problemOnSection && problem.code === "section_title";
  const problemOnAdd =
    problemOnSection && (problem.code === "section_empty" || problem.code === "too_many_questions");
  const sectionHasLocked = !!section && section.questions.some((q) => locked.has(q.id));

  return (
    <div className="space-y-6 pb-28">
      {!tableReady && (
        <div role="alert" className="rounded-lg border border-rose-pearl/50 bg-rose/20 p-4 text-sm">
          <p className="font-medium text-ink">⚠ La table des formulaires n&apos;existe pas encore.</p>
          <p className="mt-1 text-greypearl">
            Vous pouvez préparer le formulaire, mais l&apos;enregistrement échouera tant que{" "}
            <code className="rounded bg-white/70 px-1">npm run db:setup-forms</code> n&apos;a pas été lancé.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span
          className={`rounded-full border px-3 py-0.5 font-medium uppercase tracking-wider ${
            source === "database"
              ? "border-or/30 bg-or/15 text-or-deep"
              : "border-or/20 bg-rose/30 text-greypearl"
          }`}
        >
          {source === "database" ? "Personnalisé" : "Version d'origine"}
        </span>
        {source === "database" && updatedLabel && (
          <span className="text-greypearl">Modifié {updatedLabel === "à l'instant" ? updatedLabel : `le ${updatedLabel}`}</span>
        )}
        {dirty && <span className="font-medium text-or-deep">● Modifications non enregistrées</span>}
      </div>

      {problem && (!problem.sectionId || problem.code === "form_title" || problem.code === "success_title") && (
        <p id={fbId.general} role="alert" tabIndex={-1} className="rounded-lg border border-rose-pearl/50 bg-rose/20 p-3 text-sm text-rose-pearl outline-none">
          {problem.message}
        </p>
      )}

      {/* Textes du formulaire */}
      <details className="qp-card p-5" open>
        <summary className="cursor-pointer font-serif text-xl text-ink">Textes du formulaire</summary>
        <div className="mt-4 grid gap-4">
          <label className="space-y-1 text-sm">
            <span className="text-greypearl">Titre (affiché en haut des étapes)</span>
            <input
              id={fbId.formTitle}
              className={inputClass}
              maxLength={LIMITS.formTitle}
              value={def.title}
              onChange={(e) => patchMeta({ title: e.target.value })}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-greypearl">Introduction (sous le titre de la page, facultative)</span>
            <textarea
              rows={3}
              className={inputClass}
              maxLength={LIMITS.intro}
              value={def.intro}
              onChange={(e) => patchMeta({ intro: e.target.value })}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="text-greypearl">Titre de confirmation (après l&apos;envoi)</span>
              <input
                id={fbId.successTitle}
                className={inputClass}
                maxLength={LIMITS.successTitle}
                value={def.successTitle}
                onChange={(e) => patchMeta({ successTitle: e.target.value })}
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-greypearl">Message de confirmation</span>
              <textarea
                rows={3}
                className={inputClass}
                maxLength={LIMITS.successMessage}
                value={def.successMessage}
                onChange={(e) => patchMeta({ successMessage: e.target.value })}
              />
            </label>
          </div>
        </div>
      </details>

      {/* Import Google Forms */}
      <details className="qp-card p-5">
        <summary className="cursor-pointer font-serif text-xl text-ink">Importer depuis Google Forms</summary>
        <div className="mt-4 space-y-3">
          <p className="text-sm text-greypearl">
            Collez le lien d&apos;un Google Forms <strong>public</strong> (« Tous les utilisateurs disposant du
            lien ») : ses sections et ses questions sont <strong>ajoutées à la suite</strong> du formulaire, rien
            n&apos;est remplacé. Relisez-les avant d&apos;enregistrer.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              type="url"
              className={`${inputClass} min-w-0 flex-1 basis-60`}
              placeholder="https://docs.google.com/forms/…"
              aria-label="Adresse du Google Forms"
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void importGoogle();
                }
              }}
            />
            <button
              type="button"
              className="qp-btn !px-5 !py-2 !text-xs disabled:opacity-40"
              disabled={importing || !importUrl.trim()}
              onClick={() => void importGoogle()}
            >
              {importing ? "Import…" : "Importer"}
            </button>
          </div>
          {importError && (
            <p role="alert" className="text-sm text-rose-pearl">
              {importError}
            </p>
          )}
          {importNotes && (
            <div className="space-y-2 rounded-lg border border-or/30 bg-or/5 p-3 text-xs">
              <p className="font-medium text-or-deep">Import terminé : relisez les nouvelles sections.</p>
              {importNotes.skipped.length > 0 && (
                <div>
                  <p className="font-medium">Questions non importées :</p>
                  <ul className="mt-1 list-disc pl-4 text-greypearl">
                    {importNotes.skipped.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
              {importNotes.adapted.length > 0 && (
                <div>
                  <p className="font-medium">Questions adaptées :</p>
                  <ul className="mt-1 list-disc pl-4 text-greypearl">
                    {importNotes.adapted.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </details>

      {/* Sections */}
      <div className="space-y-4">
        {def.sections.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-or/20 bg-white/50 p-2">
            <button
              type="button"
              className="rounded-md px-3 py-1 text-xs text-or-deep hover:bg-rose/40 disabled:opacity-30"
              disabled={currentIndex === 0}
              onClick={() => setSectionIndex(currentIndex - 1)}
            >
              ← Précédente
            </button>
            <div className="flex flex-wrap items-center justify-center gap-1">
              {def.sections.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSectionIndex(i)}
                  title={`${s.title} — ${s.questions.length} question(s)`}
                  aria-label={`Section ${i + 1} : ${s.title}, ${s.questions.length} question(s)`}
                  aria-current={i === currentIndex ? "step" : undefined}
                  className={`h-7 min-w-7 rounded-md px-1.5 text-xs font-medium transition ${
                    i === currentIndex
                      ? "bg-or text-white"
                      : s.questions.length === 0
                        ? "border border-dashed border-or/40 text-greypearl hover:bg-rose/30"
                        : "border border-or/30 text-or-deep hover:bg-rose/30"
                  }`}
                >
                  {i + 1}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="rounded-md px-3 py-1 text-xs text-or-deep hover:bg-rose/40 disabled:opacity-30"
              disabled={currentIndex >= def.sections.length - 1}
              onClick={() => setSectionIndex(currentIndex + 1)}
            >
              Suivante →
            </button>
          </div>
        )}

        {def.sections.length === 0 && (
          <p className="rounded-lg border border-dashed border-or/40 p-6 text-center text-sm text-greypearl">
            Aucune section. Ajoutez-en une pour commencer.
          </p>
        )}

        {section && (
          <div className="qp-card !transform-none p-5">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1 space-y-2">
                <p className="qp-overline">Section {currentIndex + 1}</p>
                <input
                  id={fbId.sectionTitle(section.id)}
                  className={inputClass}
                  maxLength={LIMITS.sectionTitle}
                  placeholder="Titre de la section"
                  aria-label={`Titre de la section ${currentIndex + 1}`}
                  aria-invalid={problemOnTitle || undefined}
                  value={section.title}
                  onChange={(e) => patchSection(section.id, { title: e.target.value })}
                />
                {problemOnTitle && problem && (
                  <p role="alert" className="text-xs text-rose-pearl">
                    {problem.message}
                  </p>
                )}
                <textarea
                  rows={2}
                  className={inputClass}
                  maxLength={LIMITS.sectionDescription}
                  placeholder="Texte d'introduction de la section (facultatif)"
                  aria-label={`Description de la section ${currentIndex + 1}`}
                  value={section.description ?? ""}
                  onChange={(e) => patchSection(section.id, { description: e.target.value })}
                />
              </div>
              <div className="flex flex-col gap-1 text-xs">
                <button
                  type="button"
                  className="rounded px-2 py-1 text-greypearl hover:bg-rose/40 disabled:opacity-30"
                  disabled={currentIndex === 0}
                  onClick={() => moveSection(currentIndex, -1)}
                  aria-label={`Monter la section ${currentIndex + 1}`}
                  title="Monter la section"
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="rounded px-2 py-1 text-greypearl hover:bg-rose/40 disabled:opacity-30"
                  disabled={currentIndex === def.sections.length - 1}
                  onClick={() => moveSection(currentIndex, 1)}
                  aria-label={`Descendre la section ${currentIndex + 1}`}
                  title="Descendre la section"
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="rounded px-2 py-1 text-rose-pearl hover:bg-rose/40 disabled:opacity-30"
                  disabled={def.sections.length === 1 || sectionHasLocked}
                  onClick={() => removeSection(currentIndex)}
                  aria-label={`Supprimer la section ${currentIndex + 1}`}
                  title={
                    sectionHasLocked
                      ? "Cette section contient des questions reliées à la fiche : suppression impossible"
                      : "Supprimer la section"
                  }
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="mt-5 space-y-3">
              {section.questions.length === 0 && (
                <p className="text-center text-xs text-greypearl">Aucune question dans cette section.</p>
              )}
              {section.questions.map((q, i) => (
                <QuestionEditor
                  key={q.id}
                  question={q}
                  index={i}
                  count={section.questions.length}
                  locked={locked.has(q.id)}
                  targets={targetsFor(def, q.id)}
                  problem={problem && problem.questionId === q.id ? problem : null}
                  onChange={(patch) => updateQuestion(section.id, q.id, patch)}
                  onRemove={() => removeQuestion(section.id, q.id)}
                  onMove={(dir) => moveQuestion(section.id, i, dir)}
                />
              ))}
              <button
                id={fbId.sectionAdd(section.id)}
                type="button"
                className="qp-btn w-full !py-2 !text-xs disabled:opacity-40"
                disabled={section.questions.length >= LIMITS.questionsPerSection}
                onClick={() => addQuestion(section.id)}
              >
                + Ajouter une question
              </button>
              {problemOnAdd && problem && (
                <p role="alert" className="text-xs text-rose-pearl">
                  {problem.message}
                </p>
              )}
            </div>
          </div>
        )}

        <button
          type="button"
          className="qp-btn w-full !py-2 !text-xs disabled:opacity-40"
          disabled={def.sections.length >= LIMITS.sections}
          onClick={addSection}
        >
          + Ajouter une section
        </button>
      </div>

      {notice && (
        <p
          role={notice.type === "error" ? "alert" : "status"}
          className={`rounded-lg border p-3 text-sm ${
            notice.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-rose-pearl/50 bg-rose/20 text-rose-pearl"
          }`}
        >
          {notice.text}
        </p>
      )}

      {/* Barre d'actions */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-or/20 bg-nacre/95 px-6 py-3 backdrop-blur lg:left-64 lg:px-10">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="qp-btn qp-btn--solid !py-2 !text-xs disabled:opacity-50" disabled={saving} onClick={save}>
            {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
          <button type="button" className="qp-btn !py-2 !text-xs" onClick={openPreview}>
            Aperçu
          </button>
          {dirty && (
            <button type="button" className="text-xs text-greypearl underline" onClick={discard}>
              Annuler mes modifications
            </button>
          )}
          <span className="ml-auto flex items-center gap-4 text-xs">
            <Link href={publicPath} target="_blank" className="text-or-deep underline">
              Voir sur le site ↗
            </Link>
            {source === "database" && (
              <button type="button" className="text-rose-pearl underline disabled:opacity-40" disabled={saving} onClick={reset}>
                Revenir à la version d&apos;origine
              </button>
            )}
          </span>
        </div>
      </div>

      {previewKey !== null && (
        <PreviewModal
          key={previewKey}
          definition={prepareDefinition(def)}
          onClose={() => setPreviewKey(null)}
        />
      )}
    </div>
  );
}

/** Les autres questions à choix du formulaire : ce à quoi une question peut se référer. */
function targetsFor(def: FormDefinition, selfId: string): ConditionTarget[] {
  return flattenQuestions(def.sections)
    .filter((q) => q.id !== selfId && typeHasOptions(q.type))
    .map((q) => ({
      id: q.id,
      label: q.label || "(question sans texte)",
      options: (q.options ?? []).filter((o) => o.trim() !== ""),
    }))
    .filter((t) => t.options.length > 0);
}

/** L'aperçu : le formulaire tel que les candidates le verront, sans rien envoyer. */
function PreviewModal({ definition, onClose }: { definition: FormDefinition; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl border border-or/30 bg-nacre shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Aperçu du formulaire"
      >
        <div className="flex items-center justify-between border-b border-or/20 px-5 py-3">
          <h2 className="font-serif text-xl text-ink">Aperçu du formulaire</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer l'aperçu"
            className="rounded-md px-2 py-1 text-greypearl hover:bg-rose/40 hover:text-ink"
          >
            ✕
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-5">
          <p className="mb-4 text-xs text-greypearl">
            Tel que les candidates le verront. Vous pouvez le remplir pour tester : rien n&apos;est envoyé.
          </p>
          {definition.intro && (
            <p className="mb-4 whitespace-pre-line text-center font-serif text-lg text-greypearl">
              {definition.intro}
            </p>
          )}
          <RecruitmentWizard
            sections={definition.sections}
            formTitle={definition.title}
            successTitle={definition.successTitle}
            successMessage={definition.successMessage}
            previewMode
          />
        </div>
      </div>
    </div>
  );
}
