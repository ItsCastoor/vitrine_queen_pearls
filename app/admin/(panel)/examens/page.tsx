import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/permissions";
import { dateEnToutesLettres } from "@/lib/examens/diplome-modele";
import { formaterNote, libelleDuNiveauExamine, libelleDuResultat } from "@/lib/examens/core";
import { listeDesExamens } from "@/lib/examens/queries";
import { MESSAGES_ERREUR, MESSAGES_OK } from "@/lib/examens/messages";
import { messageDe } from "@/lib/messages";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Examens" };

/**
 * Les examens de niveau : la liste, du plus récent au plus ancien. Gardée par le module « examens ».
 * La lecture LÈVE : une liste vide s'afficherait « aucun examen » devant une base injoignable.
 */
export default async function ExamensPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erreur?: string }>;
}) {
  await requirePermission("examens");
  const { ok, erreur } = await searchParams;
  const examens = await listeDesExamens();
  const message = messageDe(MESSAGES_OK, ok);
  const refus = messageDe(MESSAGES_ERREUR, erreur);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="qp-overline mb-1">Gestion</p>
          <h1 className="qp-title text-4xl text-ink">Examens</h1>
        </div>
        <Link href="/admin/examens/nouveau" className="qp-btn qp-btn--solid">
          + Nouvel examen
        </Link>
      </div>

      {message && (
        <p role="status" className="mt-6 rounded border border-or/30 bg-nacre px-4 py-3 text-sm text-ink">
          {message}
        </p>
      )}
      {refus && (
        <p role="alert" className="mt-6 rounded border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-ink">
          {refus}
        </p>
      )}

      {examens.length === 0 ? (
        <p className="mt-10 text-sm text-ink/70">
          Aucun examen pour l&apos;instant. « Nouvel examen » ouvre la grille d&apos;évaluation du club : on la remplit
          en cochant chaque ligne, et la note sur 20 se calcule toute seule.
        </p>
      ) : (
        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-160 text-left text-sm">
            <caption className="sr-only">Les examens de niveau, du plus récent au plus ancien</caption>
            <thead>
              <tr className="border-b border-or/30 text-xs uppercase tracking-wider text-greypearl">
                <th scope="col" className="py-3 pr-4 font-medium">Date</th>
                <th scope="col" className="py-3 pr-4 font-medium">Membre</th>
                <th scope="col" className="py-3 pr-4 font-medium">Niveau</th>
                <th scope="col" className="py-3 pr-4 font-medium">Note</th>
                <th scope="col" className="py-3 pr-4 font-medium">Résultat</th>
                <th scope="col" className="py-3 pr-4 font-medium">Diplôme</th>
                <th scope="col" className="py-3 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {examens.map((e) => {
                const note = e.withGrid
                  ? e.bilan.noteSur20 === null
                    ? "—"
                    : `${formaterNote(e.bilan.noteSur20)}/20${e.bilan.complet ? "" : " (provisoire)"}`
                  : e.manualNoteTenths === null
                    ? "sans grille"
                    : `${formaterNote(e.manualNoteTenths / 10)}/20 (saisie)`;
                return (
                  <tr key={e.id} className="border-b border-or/10">
                    <td className="py-3 pr-4 whitespace-nowrap">{dateEnToutesLettres(e.examDate)}</td>
                    <td className="py-3 pr-4 font-medium text-ink">{e.nom}</td>
                    <td className="py-3 pr-4">{libelleDuNiveauExamine(e.level)}</td>
                    <td className="py-3 pr-4 whitespace-nowrap">{note}</td>
                    <td className="py-3 pr-4">
                      <span className={e.result === "valide" ? "font-medium text-or-deep" : "text-ink/80"}>
                        {e.result === "valide" ? "✓ " : ""}
                        {libelleDuResultat(e.result)}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-ink/70">
                      {e.result !== "valide" ? "—" : e.diplomaSentAt ? (e.envoiReserve ? "À vérifier" : "Envoyé") : "À envoyer"}
                    </td>
                    <td className="py-3 text-right">
                      <Link href={`/admin/examens/${e.id}`} className="text-xs text-or-deep underline">
                        Ouvrir
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
