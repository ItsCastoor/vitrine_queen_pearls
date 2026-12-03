"use client";

import {
  LIMITS,
  QUESTION_TYPES,
  QUESTION_TYPE_LABELS,
  typeHasOptions,
  type Question,
  type QuestionType,
} from "@/lib/forms/types";
import type { FormProblem } from "@/lib/forms/problems";

export const inputClass =
  "w-full rounded-lg border border-or/30 bg-white/70 px-3 py-2 text-sm outline-none transition focus:border-or";

/** Identifiants des éléments que le constructeur sait désigner (focus, messages d'erreur). */
export const fbId = {
  formTitle: "fb-form-title",
  successTitle: "fb-success-title",
  general: "fb-general-error",
  sectionTitle: (id: string) => `fb-s-${id}-title`,
  sectionAdd: (id: string) => `fb-s-${id}-add`,
  questionLabel: (id: string) => `fb-q-${id}-label`,
  questionOptions: (id: string) => `fb-q-${id}-options`,
};

/** Une question à laquelle une autre peut se référer (« obligatoire seulement si… »). */
export interface ConditionTarget {
  id: string;
  label: string;
  options: string[];
}

const iconButton =
  "rounded p-1.5 text-xs leading-none text-greypearl transition hover:bg-rose/40 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30";

export function QuestionEditor({
  question,
  index,
  count,
  locked,
  targets,
  problem,
  onChange,
  onRemove,
  onMove,
}: {
  question: Question;
  index: number;
  count: number;
  /** Question reliée à la fiche de candidature : ni supprimable, ni changeable de type. */
  locked: boolean;
  /** Les AUTRES questions à choix du formulaire. */
  targets: ConditionTarget[];
  /** Le problème signalé sur CETTE question, s'il y en a un. */
  problem?: FormProblem | null;
  onChange: (patch: Partial<Question>) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  const number = `Question ${index + 1}`;
  const withOptions = typeHasOptions(question.type);
  const onLabel = problem?.code === "question_label";
  const onOptions = !!problem && !onLabel && problem.code !== "condition_orphan";
  const condition = question.requiredIf;
  const target = condition ? targets.find((t) => t.id === condition.field) : undefined;
  const conditionValues = condition
    ? Array.isArray(condition.value)
      ? condition.value
      : [condition.value]
    : [];

  function changeType(type: QuestionType) {
    onChange({
      type,
      options: typeHasOptions(type) ? (question.options?.length ? question.options : [""]) : undefined,
      requireAll: type === "checkbox" ? question.requireAll : undefined,
    });
  }

  function setOption(i: number, value: string) {
    const options = [...(question.options ?? [])];
    options[i] = value;
    onChange({ options });
  }

  function toggleConditionValue(option: string) {
    if (!condition) return;
    const next = conditionValues.includes(option)
      ? conditionValues.filter((v) => v !== option)
      : [...conditionValues, option];
    if (next.length === 0) return; // une condition garde toujours une valeur
    onChange({ requiredIf: { field: condition.field, value: next.length === 1 ? next[0] : next } });
  }

  function pickTarget(id: string) {
    const t = targets.find((x) => x.id === id);
    if (!t) return;
    onChange({ requiredIf: { field: t.id, value: t.options[0] ?? "" } });
  }

  return (
    <div className="space-y-3 rounded-xl border border-or/20 bg-white/60 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs uppercase tracking-wider text-or-deep">
          {number}
          {locked && (
            <span
              title="Cette question alimente la fiche de candidature (liste admin, notification Discord…) : son texte est modifiable, elle ne peut pas être supprimée."
              className="ml-2 rounded-full bg-or/15 px-2 py-0.5 text-[10px] normal-case tracking-normal text-or-deep"
            >
              🔒 reliée à la fiche
            </span>
          )}
        </p>
        <div className="flex items-center gap-0.5">
          <button type="button" className={iconButton} onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Monter (${number})`} title="Monter">
            ↑
          </button>
          <button type="button" className={iconButton} onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Descendre (${number})`} title="Descendre">
            ↓
          </button>
          <button
            type="button"
            className={`${iconButton} hover:!text-rose-pearl`}
            onClick={onRemove}
            disabled={locked}
            aria-label={`Supprimer (${number})`}
            title={locked ? "Question reliée à la fiche : suppression impossible" : "Supprimer la question"}
          >
            ✕
          </button>
        </div>
      </div>

      <div className="space-y-1">
        <textarea
          id={fbId.questionLabel(question.id)}
          rows={2}
          maxLength={LIMITS.label}
          className={inputClass}
          placeholder="Texte de la question"
          aria-label={`Texte de la ${number.toLowerCase()}`}
          aria-invalid={onLabel || undefined}
          value={question.label}
          onChange={(e) => onChange({ label: e.target.value })}
        />
        {onLabel && problem && (
          <p role="alert" className="text-xs text-rose-pearl">
            {problem.message}
          </p>
        )}
      </div>

      <input
        className={inputClass}
        maxLength={LIMITS.help}
        placeholder="Aide affichée sous la question (facultatif)"
        aria-label={`Aide de la ${number.toLowerCase()}`}
        value={question.help ?? ""}
        onChange={(e) => onChange({ help: e.target.value })}
      />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-greypearl">Type</span>
          <select
            className={`${inputClass} !w-auto`}
            value={question.type}
            disabled={locked}
            onChange={(e) => changeType(e.target.value as QuestionType)}
            aria-label={`Type de la ${number.toLowerCase()}`}
          >
            {QUESTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {QUESTION_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            className="accent-or"
            checked={!!question.required}
            onChange={(e) => onChange({ required: e.target.checked, requiredIf: e.target.checked ? undefined : question.requiredIf })}
          />
          Obligatoire
        </label>
        {question.type === "checkbox" && (
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              className="accent-or"
              checked={!!question.requireAll}
              onChange={(e) => onChange({ requireAll: e.target.checked })}
            />
            Toutes les cases doivent être cochées
          </label>
        )}
      </div>

      {withOptions && (
        <div
          id={fbId.questionOptions(question.id)}
          role="group"
          aria-label={`Options de la ${number.toLowerCase()}`}
          tabIndex={-1}
          className="space-y-1.5 outline-none"
        >
          <p className="text-xs text-greypearl">Options de réponse</p>
          {(question.options ?? []).map((opt, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                className={inputClass}
                maxLength={LIMITS.option}
                placeholder={`Option ${i + 1}`}
                aria-label={`Option ${i + 1} (${number})`}
                value={opt}
                onChange={(e) => setOption(i, e.target.value)}
              />
              <button
                type="button"
                className={iconButton}
                aria-label={`Retirer l'option ${i + 1} (${number})`}
                title="Retirer l'option"
                onClick={() => onChange({ options: (question.options ?? []).filter((_, k) => k !== i) })}
              >
                ✕
              </button>
            </div>
          ))}
          <button
            type="button"
            className="text-xs text-or-deep underline disabled:opacity-40"
            disabled={(question.options?.length ?? 0) >= LIMITS.options}
            onClick={() => onChange({ options: [...(question.options ?? []), ""] })}
          >
            + Ajouter une option
          </button>
          {onOptions && problem && (
            <p role="alert" className="text-xs text-rose-pearl">
              {problem.message}
            </p>
          )}
        </div>
      )}

      {/* « Obligatoire seulement si… » : n'a de sens que pour une question qui n'est pas déjà obligatoire. */}
      {!question.required && (
        <div className="rounded-lg border border-dashed border-or/30 p-3 text-sm">
          {condition ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-greypearl">Obligatoire seulement si</span>
                <select
                  className={`${inputClass} !w-auto max-w-full`}
                  value={condition.field}
                  onChange={(e) => pickTarget(e.target.value)}
                  aria-label={`Question qui déclenche l'obligation (${number})`}
                >
                  {!target && <option value={condition.field}>(question introuvable)</option>}
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label.split("\n")[0].slice(0, 70)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="text-xs text-rose-pearl underline"
                  onClick={() => onChange({ requiredIf: undefined })}
                >
                  Retirer la condition
                </button>
              </div>
              {target && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="text-greypearl">a pour réponse :</span>
                  {target.options.map((opt) => (
                    <label key={opt} className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        className="accent-or"
                        checked={conditionValues.includes(opt)}
                        onChange={() => toggleConditionValue(opt)}
                      />
                      {opt}
                    </label>
                  ))}
                </div>
              )}
              {problem?.code === "condition_orphan" && (
                <p role="alert" className="text-xs text-rose-pearl">
                  {problem.message}
                </p>
              )}
            </div>
          ) : (
            <button
              type="button"
              className="text-xs text-or-deep underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-40"
              disabled={targets.length === 0}
              title={targets.length === 0 ? "Il faut une autre question à choix (choix unique, liste, cases) dans le formulaire." : undefined}
              onClick={() => targets[0] && pickTarget(targets[0].id)}
            >
              + Rendre obligatoire seulement selon une autre réponse
            </button>
          )}
        </div>
      )}
    </div>
  );
}
