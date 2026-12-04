import type { Metadata } from "next";
import { addDays, libelleSemaine, maintenantIci, mondayOf } from "@/lib/dates";
import { PRESENCES_REQUISES, semaineDemandee, type Presence } from "@/lib/presences/core";
import { presencesDe, presencesEntre } from "@/lib/presences/queries";
import { contexteDuCompte, type ContexteDuSuivi } from "@/lib/presences/suivi-queries";
import type { DaySchedule } from "@/lib/schedule/core";
import { getWeek } from "@/lib/schedule/queries";
import { phraseHorsProgramme, vueDeLaSemaine } from "@/lib/membre/regles";
import { exigerMembre } from "@/lib/membre/session";
import { ActivitesSemaine } from "@/components/espace/ActivitesSemaine";
import { CompteurSemaine } from "@/components/espace/CompteurSemaine";
import { NavigationSemaine } from "@/components/espace/NavigationSemaine";

export const metadata: Metadata = { title: "Mes présences", robots: { index: false, follow: false } };

/**
 * Les présences du membre connecté, semaine par semaine (`?semaine=<lundi>`, lu par
 * `semaineDemandee`) : le compteur de l'obligation, puis les activités du programme,
 * chacune avec son bouton. Les mêmes que « Mes présences » du bot, la même table,
 * les mêmes règles (`lib/presences/core.ts`), le même juge des semaines que
 * l'administration (`suiviDesSemaines`, avec l'arrivée et les excuses de la fiche).
 *
 * Le programme se lit en STRICT. Le repli tolérant de l'emploi du temps, fait pour
 * que la vitrine reste affichable, rendrait ici une semaine vide — « 0 / 2, aucune
 * activité » —, ou une semaine sans ses annulations, avec des boutons sur des
 * séances qui n'auront pas lieu. Une lecture impossible se DIT.
 */

export default async function MesPresences({
  searchParams,
}: {
  searchParams: Promise<{ semaine?: string }>;
}) {
  const m = await exigerMembre();
  const { semaine: semaineBrute } = await searchParams;
  const maintenant = maintenantIci();
  const lundi = semaineDemandee(semaineBrute, maintenant.date);
  const courante = lundi === mondayOf(maintenant.date);

  let lu: {
    jours: DaySchedule[];
    presences: Presence[];
    presencesDeTous: Presence[];
    contexte: ContexteDuSuivi;
  } | null = null;
  try {
    // `presencesDeTous` : une requête sur la semaine. Elles disent quelles activités ont
    // eu lieu avant de quitter le programme, pour que le verdict de la semaine ne
    // dépende pas de qui la regarde (voir `vueDeLaSemaine`).
    const [jours, presences, presencesDeTous, contexte] = await Promise.all([
      getWeek(lundi, true),
      presencesDe(m.discordUserId, lundi, addDays(lundi, 6)),
      presencesEntre(lundi, addDays(lundi, 6)),
      contexteDuCompte(m.discordUserId, lundi, addDays(lundi, 6)),
    ]);
    lu = { jours, presences, presencesDeTous, contexte };
  } catch (e) {
    console.error("[espace] lecture des presences impossible :", e);
  }

  let contenu: React.ReactNode;
  if (!lu) {
    contenu = (
      <p role="alert" className="mt-5 rounded-xl border border-danger/40 bg-danger/10 px-5 py-4 text-sm text-danger">
        Le programme de cette semaine n&apos;a pas pu être lu pour le moment. Tes présences ne sont pas perdues :
        réessaie dans un instant.
      </p>
    );
  } else {
    const { compteur, semaine } = vueDeLaSemaine({ lundi, ...lu, maintenant });
    const horsProgramme = phraseHorsProgramme(semaine.horsProgramme, semaine.horsProgrammeAujourdHui);

    contenu = (
      <>
        <div className="mt-5">
          <CompteurSemaine etat={compteur} courante={courante} />
        </div>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-mist">
          {`Annonce les activités où tu viens : au moins ${PRESENCES_REQUISES} par semaine, du lundi au dimanche. C'est la même liste que le bouton « Mes présences » sur Discord. Une activité commencée ne se change plus.`}
        </p>
        <div className="mt-6">
          <ActivitesSemaine semaine={semaine} lundi={lundi} maintenant={maintenant} />
        </div>
        {horsProgramme && <p className="mt-5 text-sm text-mist">{horsProgramme}</p>}
      </>
    );
  }

  return (
    <>
      <section
        aria-labelledby="titre-semaine"
        className="rounded-2xl border border-gold/30 bg-surface/75 p-4 backdrop-blur-sm sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="titre-semaine" className="font-serif text-2xl text-gold-light">
            {`Semaine ${libelleSemaine(lundi)}`}
          </h2>
          <NavigationSemaine lundi={lundi} aujourdHui={maintenant.date} />
        </div>
        {contenu}
      </section>
    </>
  );
}
