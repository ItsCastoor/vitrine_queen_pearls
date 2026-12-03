import Link from "next/link";
import { hasPermission } from "@/lib/auth/permissions";
import { redirect } from "next/navigation";
import { FORM_KEYS, FORM_REGISTRY, type FormMeta } from "@/lib/forms/registry";
import { formsTableReady, loadAllForms } from "@/lib/forms/store";
import { flattenQuestions } from "@/lib/forms/types";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function FormsIndexPage() {
  const [canRecruit, canPartner] = await Promise.all([
    hasPermission("recrutement"),
    hasPermission("partenaires"),
  ]);
  if (!canRecruit && !canPartner) redirect("/admin");

  const [forms, tableReady] = await Promise.all([loadAllForms(), formsTableReady()]);
  const visible: FormMeta[] = FORM_KEYS.map((k) => FORM_REGISTRY[k]).filter((m) =>
    m.permission === "recrutement" ? canRecruit : canPartner,
  );
  const groups = ["Recrutement", "Partenariats"] as const;

  return (
    <div>
      <p className="qp-overline mb-1">Contenu</p>
      <h1 className="qp-title text-4xl text-ink">Formulaires</h1>
      <p className="mt-2 max-w-2xl text-sm text-greypearl">
        Les formulaires du site se construisent ici : sections, questions, types de réponse,
        conditions. Tant qu&apos;un formulaire n&apos;est pas modifié, c&apos;est sa version
        d&apos;origine qui s&apos;affiche.
      </p>

      {!tableReady && (
        <div role="alert" className="mt-6 rounded-lg border border-rose-pearl/50 bg-rose/20 p-4 text-sm text-ink">
          <p className="font-medium">⚠ La table des formulaires n&apos;existe pas encore sur ce serveur.</p>
          <p className="mt-1 text-greypearl">
            Les formulaires d&apos;origine fonctionnent, mais rien ne peut être enregistré. Lancez{" "}
            <code className="rounded bg-white/70 px-1">npm run db:setup-forms</code> (tunnel SSH ouvert,
            voir le README).
          </p>
        </div>
      )}

      {groups.map((group) => {
        const list = visible.filter((m) => m.group === group);
        if (list.length === 0) return null;
        return (
          <section key={group} className="mt-10">
            <h2 className="qp-title mb-4 text-2xl text-ink">{group}</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((meta) => {
                const loaded = forms[meta.key];
                const questions = flattenQuestions(loaded.definition.sections).length;
                const custom = loaded.source === "database";
                return (
                  <article key={meta.key} className="qp-card flex flex-col gap-3 p-5">
                    <div>
                      <h3 className="qp-title text-xl text-ink">{meta.label}</h3>
                      <p className="mt-1 text-xs text-greypearl">
                        {loaded.definition.sections.length} section(s) · {questions} question(s)
                      </p>
                    </div>
                    <span
                      className={`w-fit rounded-full border px-3 py-0.5 text-[11px] font-medium uppercase tracking-wider ${
                        custom
                          ? "border-or/30 bg-or/15 text-or-deep"
                          : "border-or/20 bg-rose/30 text-greypearl"
                      }`}
                    >
                      {custom ? "Personnalisé" : "Version d'origine"}
                    </span>
                    {custom && loaded.updatedAt && (
                      <p className="text-xs text-greypearl">Modifié le {formatDate(loaded.updatedAt)}</p>
                    )}
                    <div className="mt-auto flex flex-wrap items-center gap-4 pt-2">
                      <Link href={`/admin/formulaires/${meta.key}`} className="qp-btn qp-btn--solid !px-5 !py-2 !text-xs">
                        Modifier
                      </Link>
                      <Link href={meta.publicPath} target="_blank" className="text-xs text-or-deep underline">
                        Voir sur le site ↗
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
