"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import type { FieldDef } from "@/lib/admin/registry";
import { SCHEDULE_DAYS, parseSchedule } from "@/lib/partnership/schedule";
import { mentionsCochees } from "@/lib/schedule/mentions";
import { ImageField } from "./ImageField";

function toDateTimeLocal(value: unknown): string {
  if (!value) return "";
  const d = new Date(value as string);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

/**
 * Un jour (`date`) arrive de la base en CHAÎNE « YYYY-MM-DD » (`mode: "string"`) :
 * il s'affiche tel quel. Le relire en `Date` puis en heure locale le décalait d'un
 * jour dans un fuseau à l'ouest de Greenwich.
 */
function toDateLocal(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const d = new Date(value as string);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="qp-btn qp-btn--solid">
      {pending ? "Enregistrement…" : "Enregistrer"}
    </button>
  );
}

const inputClass =
  "w-full rounded-lg border border-or/30 bg-white/70 px-4 py-3 outline-none focus:border-or";

function ScheduleField({
  name,
  defaultValue,
}: {
  name: string;
  defaultValue: unknown;
}) {
  const [days, setDays] = useState<Record<string, string>>(() =>
    parseSchedule(defaultValue),
  );

  return (
    <div className="space-y-2">
      <input type="hidden" name={name} value={JSON.stringify(days)} />
      {SCHEDULE_DAYS.map((d) => (
        <div key={d.key} className="flex items-center gap-3">
          <span className="w-24 shrink-0 text-sm text-ink/70">{d.label}</span>
          <input
            type="text"
            value={days[d.key] ?? ""}
            placeholder="—"
            onChange={(e) =>
              setDays((prev) => ({ ...prev, [d.key]: e.target.value }))
            }
            className={inputClass}
          />
        </div>
      ))}
    </div>
  );
}

export function ResourceForm({
  action,
  fields,
  values,
}: {
  action: (formData: FormData) => void | Promise<void>;
  fields: FieldDef[];
  values: Record<string, unknown>;
}) {
  const conditionFields = new Set(
    fields.filter((f) => f.showIf).map((f) => f.showIf!.field),
  );

  const [watched, setWatched] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const f of fields) {
      if (!conditionFields.has(f.name)) continue;
      if (f.type === "boolean") {
        // Une coche de bascule est cochée si un champ qu'elle contrôle a déjà une valeur.
        const controlled = fields.filter((x) => x.showIf?.field === f.name);
        const anySet = controlled.some((x) => {
          const cv = values[x.name];
          return cv != null && cv !== "";
        });
        init[f.name] = anySet || Boolean(values[f.name]) ? "true" : "false";
      } else if (f.type === "select") {
        init[f.name] =
          (values[f.name] as string) ?? (f.options?.[0]?.value ?? "");
      } else {
        init[f.name] = (values[f.name] as string) ?? "";
      }
    }
    return init;
  });

  const watchHandler = (name: string) =>
    conditionFields.has(name)
      ? (e: { target: { value: string } }) =>
          setWatched((w) => ({ ...w, [name]: e.target.value }))
      : undefined;

  const isVisible = (f: FieldDef) => {
    if (!f.showIf) return true;
    const cur = watched[f.showIf.field];
    const exp = f.showIf.value;
    return Array.isArray(exp) ? exp.includes(cur) : cur === exp;
  };

  return (
    <form action={action} className="qp-card max-w-2xl space-y-6 p-8">
      {fields.map((f) => {
        if (!isVisible(f)) return null;
        const v = values[f.name];

        // Des cases qui portent toutes le même nom : le formulaire envoie celles qui sont
        // cochées. Un groupe de cases est un fieldset, avec sa légende — pas un `label`
        // orphelin — et l'aide lui est reliée.
        if (f.type === "mentions") {
          const cochees = mentionsCochees(v as string | null);
          const aide = `${f.name}-aide`;
          return (
            <fieldset key={f.name} aria-describedby={f.help ? aide : undefined}>
              <legend className="qp-overline mb-2 block">{f.label}</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {f.options?.map((o) => (
                  <label key={o.value} className="flex items-center gap-2 text-sm text-ink/80">
                    <input
                      name={f.name}
                      type="checkbox"
                      value={o.value}
                      defaultChecked={cochees.includes(o.value)}
                      className="h-4 w-4 accent-or"
                    />
                    {o.label}
                  </label>
                ))}
              </div>
              {f.help && (
                <p id={aide} className="mt-1 text-xs text-greypearl">
                  {f.help}
                </p>
              )}
            </fieldset>
          );
        }

        return (
          <div key={f.name}>
            <label className="qp-overline mb-2 block">
              {f.label} {f.required && "*"}
            </label>

            {f.type === "textarea" && (
              <textarea
                name={f.name}
                rows={4}
                required={f.required}
                defaultValue={(v as string) ?? ""}
                onChange={watchHandler(f.name)}
                className={inputClass}
              />
            )}

            {f.type === "markdown" && (
              <textarea
                name={f.name}
                rows={10}
                required={f.required}
                defaultValue={(v as string) ?? ""}
                onChange={watchHandler(f.name)}
                className={`${inputClass} font-mono text-sm`}
              />
            )}

            {f.type === "text" && (
              <input
                name={f.name}
                type="text"
                required={f.required}
                defaultValue={(v as string) ?? ""}
                onChange={watchHandler(f.name)}
                className={inputClass}
              />
            )}

            {f.type === "number" && (
              <input
                name={f.name}
                type="number"
                required={f.required}
                defaultValue={(v as number) ?? 0}
                onChange={watchHandler(f.name)}
                className={inputClass}
              />
            )}

            {f.type === "boolean" && (
              <label className="flex items-center gap-3">
                <input
                  name={f.name}
                  type="checkbox"
                  defaultChecked={
                    conditionFields.has(f.name)
                      ? watched[f.name] === "true"
                      : Boolean(v)
                  }
                  onChange={
                    conditionFields.has(f.name)
                      ? (e) =>
                          setWatched((w) => ({
                            ...w,
                            [f.name]: e.target.checked ? "true" : "false",
                          }))
                      : undefined
                  }
                  className="h-5 w-5 accent-or"
                />
                <span className="text-sm text-ink/70">Oui</span>
              </label>
            )}

            {f.type === "schedule" && (
              <ScheduleField name={f.name} defaultValue={v} />
            )}


            {f.type === "datetime" && (
              <input
                name={f.name}
                type="datetime-local"
                defaultValue={toDateTimeLocal(v)}
                className={inputClass}
              />
            )}

            {f.type === "date" && (
              <input
                name={f.name}
                type="date"
                defaultValue={toDateLocal(v)}
                className={inputClass}
              />
            )}

            {f.type === "time" && (
              <input
                name={f.name}
                type="time"
                defaultValue={(v as string) ?? ""}
                className={inputClass}
              />
            )}

            {f.type === "select" && (
              <select
                name={f.name}
                defaultValue={(v as string) ?? f.options?.[0]?.value ?? ""}
                onChange={watchHandler(f.name)}
                className={inputClass}
              >
                {f.options?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            )}

            {f.type === "image" && (
              <ImageField
                name={f.name}
                defaultValue={(v as string) ?? ""}
                category={f.uploadCategory}
                required={f.required}
              />
            )}

            {f.help && <p className="mt-1 text-xs text-greypearl">{f.help}</p>}
          </div>
        );
      })}

      <SubmitButton />
    </form>
  );
}
