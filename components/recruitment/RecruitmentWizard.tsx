"use client";

import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import { isQuestionRequired, type FormSection, type Question } from "@/lib/forms/types";
import { checkQuestion, type Answers } from "@/lib/forms/answers";
import type { ActionState } from "@/app/actions/public";

const initial: ActionState = { ok: false };

/** Action sans effet : l'aperçu de l'admin n'envoie rien. */
const noopAction = async (): Promise<ActionState> => ({ ok: false });

const inputClass =
  "w-full rounded-lg border border-or/30 bg-white/70 px-4 py-3 outline-none transition focus:border-or";

function QuestionField({
  question,
  value,
  onChange,
  onFileChange,
  error,
  allAnswers,
}: {
  question: Question;
  value: string | string[] | undefined;
  onChange: (v: string | string[]) => void;
  onFileChange?: (id: string, file: File | null) => void;
  error?: string;
  allAnswers: Answers;
}) {
  const isRequired = isQuestionRequired(question, allAnswers);
  const [preview, setPreview] = useState<string | null>(null);

  return (
    <fieldset className="space-y-2">
      <legend className="whitespace-pre-line font-serif text-lg text-ink">
        {question.label}
        {isRequired && <span className="text-rose-pearl"> *</span>}
      </legend>
      {question.help && (
        <p className="text-sm text-greypearl">{question.help}</p>
      )}

      {question.type === "short" && (
        <input
          className={inputClass}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      {question.type === "para" && (
        <textarea
          rows={4}
          className={inputClass}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      {question.type === "number" && (
        <input
          type="number"
          step="any"
          inputMode="decimal"
          className={`${inputClass} sm:w-48`}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      {question.type === "date" && (
        <input
          type="date"
          className={`${inputClass} sm:w-60`}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      {question.type === "select" && (
        <select
          className={inputClass}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Choisir…</option>
          {question.options?.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      )}

      {question.type === "radio" && (
        <div className="space-y-2">
          {question.options?.map((opt) => (
            <label
              key={opt}
              className={`flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 transition ${
                value === opt
                  ? "border-or bg-or/10"
                  : "border-or/20 bg-white/50 hover:border-or/50"
              }`}
            >
              <input
                type="radio"
                name={question.id}
                className="accent-or"
                checked={value === opt}
                onChange={() => onChange(opt)}
              />
              <span className="text-ink/80">{opt}</span>
            </label>
          ))}
        </div>
      )}

      {question.type === "checkbox" && (
        <div className="space-y-2">
          {question.options?.map((opt) => {
            const arr = Array.isArray(value) ? value : [];
            const checked = arr.includes(opt);
            return (
              <label
                key={opt}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 transition ${
                  checked
                    ? "border-or bg-or/10"
                    : "border-or/20 bg-white/50 hover:border-or/50"
                }`}
              >
                <input
                  type="checkbox"
                  className="mt-1 accent-or"
                  checked={checked}
                  onChange={() =>
                    onChange(
                      checked ? arr.filter((x) => x !== opt) : [...arr, opt],
                    )
                  }
                />
                <span className="text-ink/80">{opt}</span>
              </label>
            );
          })}
        </div>
      )}

      {question.type === "file" && (
        <div className="space-y-3">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="block w-full text-sm text-greypearl file:mr-4 file:cursor-pointer file:rounded-lg file:border file:border-or/30 file:bg-white/70 file:px-4 file:py-2 file:text-sm file:text-ink hover:file:border-or"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              onChange(f ? f.name : "");
              onFileChange?.(question.id, f);
              if (f) {
                const url = URL.createObjectURL(f);
                setPreview(url);
              } else {
                setPreview(null);
              }
            }}
          />
          {preview && (
            <div className="relative h-24 w-24 overflow-hidden rounded-lg border border-or/20">
              <Image src={preview} alt="Aperçu" fill className="object-contain" unoptimized />
            </div>
          )}
        </div>
      )}

      {error && <p className="text-sm text-rose-pearl">{error}</p>}
    </fieldset>
  );
}

export function RecruitmentWizard({
  sections,
  formTitle,
  action,
  formId,
  successTitle = "Candidature envoyée 🤍",
  successMessage = "Merci pour ta candidature aux Queen Pearls. Le staff l'étudiera avec soin et reviendra vers toi sur Discord.",
  previewMode = false,
}: {
  sections: FormSection[];
  formTitle: string;
  action?: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  formId?: string;
  successTitle?: string;
  successMessage?: string;
  /** Aperçu de l'admin : le parcours est complet, mais rien n'est envoyé. */
  previewMode?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action ?? noopAction, initial);
  const [, startTransition] = useTransition();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Answers>({});
  const [files, setFiles] = useState<Record<string, File>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [previewDone, setPreviewDone] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const total = sections.length;
  const section = sections[step];
  const isLast = step === total - 1;
  const payload = useMemo(() => JSON.stringify(answers), [answers]);

  function setAnswer(id: string, v: string | string[]) {
    setAnswers((prev) => ({ ...prev, [id]: v }));
    setErrors((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  function setFile(id: string, file: File | null) {
    setFiles((prev) => {
      const next = { ...prev };
      if (file) next[id] = file;
      else delete next[id];
      return next;
    });
    setErrors((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  /** Même contrôle que le serveur (lib/forms/answers.ts) : l'étape ne passe pas si une réponse serait refusée. */
  function validateSection(): boolean {
    const next: Record<string, string> = {};
    for (const q of section.questions) {
      const { error } = checkQuestion(q, answers[q.id], answers, !!files[q.id]);
      if (error) next[q.id] = error;
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function goNext() {
    if (validateSection()) {
      setStep((s) => Math.min(s + 1, total - 1));
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function goBack() {
    setStep((s) => Math.max(s - 1, 0));
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (state.ok) {
    return (
      <div className="qp-card p-10 text-center">
        <span className="qp-pearl mx-auto mb-5 block" />
        <h3 className="qp-title text-2xl text-ink">{successTitle}</h3>
        <p className="mt-3 font-serif text-lg text-ink/80">{successMessage}</p>
      </div>
    );
  }

  if (!section) return null;

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        if (!validateSection()) return;
        if (previewMode) {
          setPreviewDone(true);
          return;
        }
        // Build FormData manually to include file uploads
        const fd = new FormData();
        fd.append("payload", payload);
        if (formId) fd.append("formId", formId);
        for (const [name, file] of Object.entries(files)) {
          fd.append(name, file);
        }
        startTransition(() => formAction(fd));
      }}
      className="qp-card p-6 sm:p-8"
    >
      <input type="hidden" name="payload" value={payload} />
      {formId && <input type="hidden" name="formId" value={formId} />}

      <div className="mb-6">
        <div className="flex items-baseline justify-between">
          <p className="qp-overline">
            Étape {step + 1} / {total}
          </p>
          <p className="text-xs text-greypearl">{formTitle}</p>
        </div>
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-or/15">
          <div
            className="h-full rounded-full bg-or transition-all duration-500"
            style={{ width: `${((step + 1) / total) * 100}%` }}
          />
        </div>
        <h3 className="qp-title mt-5 text-2xl text-ink">{section.title}</h3>
        {section.description && (
          <p className="mt-2 whitespace-pre-line text-sm text-greypearl">{section.description}</p>
        )}
      </div>

      <p className="mb-5 text-xs text-greypearl">
        Les champs marqués d&apos;un <span className="text-rose-pearl font-medium">*</span> sont obligatoires.
      </p>

      <div className="space-y-7">
        {section.questions.map((q) => (
          <QuestionField
            key={q.id}
            question={q}
            value={answers[q.id]}
            error={errors[q.id]}
            onChange={(v) => setAnswer(q.id, v)}
            onFileChange={setFile}
            allAnswers={answers}
          />
        ))}
      </div>

      {state.error && (
        <p className="mt-6 text-sm text-rose-pearl">{state.error}</p>
      )}

      {previewDone && (
        <p className="mt-6 rounded-lg border border-or/30 bg-or/10 px-4 py-3 text-sm text-or-deep">
          Aperçu : le formulaire est complet et rien n&apos;a été envoyé.
        </p>
      )}

      <div className="mt-8 flex items-center justify-between gap-4 border-t border-or/10 pt-6">
        <button
          type="button"
          onClick={goBack}
          disabled={step === 0}
          className="qp-btn disabled:cursor-not-allowed disabled:opacity-40"
        >
          ← Précédent
        </button>

        {isLast ? (
          <button
            key="envoyer"
            type="submit"
            disabled={pending}
            className="qp-btn qp-btn--solid"
          >
            {previewMode ? "Terminer l'aperçu" : pending ? "Envoi…" : "Envoyer ma candidature"}
          </button>
        ) : (
          <button
            key="suivant"
            type="button"
            onClick={goNext}
            className="qp-btn qp-btn--solid"
          >
            Suivant →
          </button>
        )}
      </div>
    </form>
  );
}
