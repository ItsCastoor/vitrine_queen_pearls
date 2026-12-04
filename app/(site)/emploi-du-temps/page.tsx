import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { WeekGrid } from "@/components/schedule/WeekGrid";
import { getWeek } from "@/lib/schedule/queries";
import { addDays, aujourdHuiIci, lundiDemande, mondayOf } from "@/lib/schedule/core";
import { CATEGORY_LIST } from "@/lib/schedule/categories";
import { fichesDe } from "@/lib/schedule/reports";
import { FicheModale, aDuDetail } from "@/components/schedule/FicheModale";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Emploi du temps" };

const MOIS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

/** « 14 – 20 septembre 2026 », en évitant de répéter un mois identique. */
function libelleSemaine(monday: string): string {
  const fin = addDays(monday, 6);
  const [, m1, j1] = monday.split("-").map(Number);
  const [a2, m2, j2] = fin.split("-").map(Number);
  return m1 === m2
    ? `${j1} – ${j2} ${MOIS[m2 - 1]} ${a2}`
    : `${j1} ${MOIS[m1 - 1]} – ${j2} ${MOIS[m2 - 1]} ${a2}`;
}

export default async function EmploiDuTempsPage({
  searchParams,
}: {
  searchParams: Promise<{ semaine?: string }>;
}) {
  const { semaine } = await searchParams;

  // La semaine demandée vient de l'URL, donc de n'importe qui. La bonne forme
  // ne suffit pas : « 2026-13-45 » la respecte, ne désigne aucun jour, et
  // faisait lever `mondayOf` — le visiteur recevait la page d'erreur pleine
  // page au lieu du programme. `lundiDemande` refuse aussi les dates dont la
  // semaine sortirait du calendrier représentable.
  const courante = mondayOf(aujourdHuiIci());
  const monday = lundiDemande(semaine) ?? courante;

  const jours = await getWeek(monday);

  // Les comptes rendus publies de la semaine, en une requete. Le visiteur voit
  // un repere sur les seances qui en ont une, et la modale s'ouvre par ancre.
  const occurrences = jours.flatMap((j) => j.occurrences);
  const fiches = await fichesDe(occurrences.map((o) => o.key), true);

  const precedente = addDays(monday, -7);
  const suivante = addDays(monday, 7);
  const estSemaineCourante = monday === courante;

  return (
    <>
      <PageHeader
        overline="Programme"
        title="Emploi du temps"
        intro="Le programme de la semaine, heure par heure. Les activités reviennent chaque semaine, sauf mention contraire."
      />

      <section className="mx-auto max-w-6xl px-6 pb-24">
        {/* Navigation : de simples liens, donc fonctionnelle sans JavaScript
            et partageable telle quelle.

            `scroll={false}` est indispensable ici : par défaut Next remonte en
            haut de page à chaque navigation, ce qui ferait disparaître la
            grille de l'écran à chaque changement de semaine alors qu'on veut
            justement comparer deux semaines au même endroit. */}
        <nav className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <Link
            href={`/emploi-du-temps?semaine=${precedente}`}
            className="qp-btn !px-5 !py-2"
            rel="prev"
            scroll={false}
          >
            ← Semaine précédente
          </Link>

          <div className="text-center">
            <p className="qp-title text-2xl text-ink">{libelleSemaine(monday)}</p>
            {!estSemaineCourante && (
              <Link
                href="/emploi-du-temps"
                className="text-xs text-gold-light underline underline-offset-4 hover:text-gold-bright"
                scroll={false}
              >
                Revenir à cette semaine
              </Link>
            )}
          </div>

          <Link
            href={`/emploi-du-temps?semaine=${suivante}`}
            className="qp-btn !px-5 !py-2"
            rel="next"
            scroll={false}
          >
            Semaine suivante →
          </Link>
        </nav>

        <WeekGrid jours={jours} fiches={fiches} />

        {occurrences
          .filter((o) => aDuDetail(o, fiches.get(o.key)))
          .map((o) => (
            <FicheModale key={o.key} o={o} fiche={fiches.get(o.key)} />
          ))}

        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
          {CATEGORY_LIST.filter((c) => c.id !== "autre").map((c) => (
            <span key={c.id} className="flex items-center gap-2 text-xs text-mist">
              <span className={`h-2.5 w-2.5 rounded-full ${c.dot}`} aria-hidden />
              {c.label}
            </span>
          ))}
        </div>

        <p className="mt-8 text-center text-sm text-mist">
          Les horaires sont donnés en heure de Paris. Une séance annulée reste affichée,
          barrée, plutôt que de disparaître sans explication.
        </p>
      </section>
    </>
  );
}
