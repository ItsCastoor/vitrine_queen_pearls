import type { Metadata } from "next";
import { addDays, maintenantIci } from "@/lib/dates";
import { semainesGlissantes } from "@/lib/presences/core";
import { presencesDe, presencesEntre, programmesDesSemaines } from "@/lib/presences/queries";
import { suiviDesSemaines } from "@/lib/presences/suivi";
import { contexteDuCompte } from "@/lib/presences/suivi-queries";
import {
  barresParSemaine,
  calendrier,
  lundisDuCalendrier,
  moisDe,
  moisDecale,
  moisDuJour,
  type BarreSemaine,
  type CaseCalendrier,
} from "@/lib/membre/graphiques";
import { exigerMembre } from "@/lib/membre/session";
import { CalendrierPresences } from "@/components/espace/CalendrierPresences";
import { GraphiqueSemaines } from "@/components/espace/GraphiqueSemaines";
import { PanneauOnglets } from "@/components/espace/PanneauOnglets";

export const metadata: Metadata = { title: "Mes graphiques", robots: { index: false, follow: false } };

/**
 * Les graphiques des présences du membre connecté, en deux sous-onglets (`?vue=`) :
 * les dernières semaines en barres (par défaut), et le calendrier d'un mois
 * (`?mois=`, lu par `moisDe`). Sans JavaScript.
 *
 * Même règle que le compteur et que l'admin : comptent les présences sur des
 * activités au programme, et celles d'un jour passé dont l'activité a disparu depuis
 * sans être annulée (passé figé). Les semaines sont jugées par `suiviDesSemaines`,
 * le juge de l'admin, avec l'arrivée et les excuses de la fiche : une semaine que
 * l'admin n'exige pas n'est jamais montrée comme un échec. Le programme se lit en
 * STRICT — le repli tolérant de l'emploi du temps rendrait des semaines vides, donc
 * des barres à zéro que rien ne distinguerait de vraies. Une lecture impossible se dit.
 */

type Vue = "semaines" | "calendrier";

/** Le nombre de semaines du graphique en barres. */
const SEMAINES = 12;

export default async function MesGraphiques({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string; vue?: string }>;
}) {
  const m = await exigerMembre();
  const { mois: moisBrut, vue: vueBrute } = await searchParams;
  const vue: Vue = vueBrute === "calendrier" ? "calendrier" : "semaines";
  const maintenant = maintenantIci();
  const moisCourant = moisDuJour(maintenant.date);

  // Un mois venu de l'adresse passe par `moisDe` : la forme ne suffit pas (« 2026-13 »).
  const moisDemande = moisDe(moisBrut);
  const mois = moisDemande ?? moisDe(moisCourant)!;

  // Les adresses gardent le mois choisi d'un onglet à l'autre : revenir au
  // calendrier ramène au mois qu'on regardait.
  const adresse = (v: Vue, cleMois: string | null) => {
    const p = new URLSearchParams();
    if (v !== "semaines") p.set("vue", v);
    if (cleMois && cleMois !== moisCourant) p.set("mois", cleMois);
    const q = p.toString();
    return q ? `/espace/graphiques?${q}` : "/espace/graphiques";
  };
  const cleChoisie = moisDemande?.cle ?? null;

  let barres: BarreSemaine[] | null = null;
  let semaines: CaseCalendrier[][] | null = null;
  try {
    if (vue === "semaines") {
      const lundis = semainesGlissantes(maintenant.date, SEMAINES);
      const debut = lundis[0];
      const fin = addDays(lundis[lundis.length - 1], 6);
      // `presencesDeTous` : une requête sur la période. Elles disent quelles activités ont
      // eu lieu avant de quitter le programme, pour que le verdict d'une semaine ne
      // dépende pas de qui la regarde (`suiviDesSemaines`).
      const [programmes, presences, presencesDeTous, contexte] = await Promise.all([
        programmesDesSemaines(lundis),
        presencesDe(m.discordUserId, debut, fin),
        presencesEntre(debut, fin),
        contexteDuCompte(m.discordUserId, debut, fin),
      ]);
      const suivi = suiviDesSemaines({
        lundis,
        aujourdHui: maintenant.date,
        arriveeLe: contexte.arriveeLe,
        excusees: contexte.excusees,
        programmes,
        presences,
        presencesDeTous,
      });
      barres = barresParSemaine(suivi.cases, maintenant.date);
    } else {
      const lundis = lundisDuCalendrier(mois);
      const [programmes, presences] = await Promise.all([
        programmesDesSemaines(lundis),
        presencesDe(m.discordUserId, lundis[0], addDays(lundis[lundis.length - 1], 6)),
      ]);
      semaines = calendrier(mois, programmes, presences, maintenant);
    }
  } catch (e) {
    console.error("[espace] lecture des graphiques impossible :", e);
  }

  const precedent = moisDecale(mois.cle, -1);
  const suivant = moisDecale(mois.cle, 1);

  return (
    <PanneauOnglets
      libelle="Mes graphiques"
      onglets={[
        { href: adresse("semaines", cleChoisie), libelle: "Par semaine", actif: vue === "semaines" },
        { href: adresse("calendrier", cleChoisie), libelle: "Calendrier", actif: vue === "calendrier" },
      ]}
    >
      {barres && <GraphiqueSemaines barres={barres} />}
      {semaines && (
        <CalendrierPresences
          mois={mois}
          semaines={semaines}
          liens={{
            precedent: precedent && adresse("calendrier", precedent),
            courant: mois.cle === moisCourant ? null : adresse("calendrier", moisCourant),
            suivant: suivant && adresse("calendrier", suivant),
          }}
        />
      )}
      {!barres && !semaines && (
        <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-5 py-4 text-sm text-danger">
          Tes présences n&apos;ont pas pu être lues pour le moment. Réessaie dans un instant.
        </p>
      )}
    </PanneauOnglets>
  );
}
