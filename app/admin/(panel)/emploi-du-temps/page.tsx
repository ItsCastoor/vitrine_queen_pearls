import Link from "next/link";
import { hasPermission, requirePermission } from "@/lib/auth/permissions";
import { getSlots, getWeek } from "@/lib/schedule/queries";
import { addDays, aujourdHuiIci, lundiDemande, mondayOf, weekDates } from "@/lib/schedule/core";
import { CATEGORY_LIST } from "@/lib/schedule/categories";
import { AdminWeekGrid } from "@/components/schedule/AdminWeekGrid";
import { PanneauAjout, PanneauSeance, type PresencesSeance } from "@/components/schedule/PlanningPanels";
import { ProgrammeRecurrent } from "@/components/schedule/ProgrammeRecurrent";
import { ficheDe } from "@/lib/schedule/reports";
import { presencesEntre, presencesPour } from "@/lib/presences/queries";
import { fiches } from "@/lib/membre/fiches";

export const dynamic = "force-dynamic";

/**
 * Emploi du temps — un seul écran pour les deux niveaux.
 *
 * Il y en avait deux : la grille des exceptions d'un côté, la liste des
 * créneaux récurrents de l'autre. C'était une distinction d'ingénieur — deux
 * tables, deux logiques — imposée à quelqu'un pour qui il n'y a qu'un sujet :
 * ce qui se passe à l'écurie.
 *
 * La grille reste la vue principale, et le programme de fond vit en dessous.
 * Cliquer une séance ouvre un panneau qui propose explicitement les deux
 * portées : cette semaine seulement, ou toutes les semaines.
 *
 * Le formulaire d'un créneau reste servi par le CRUD générique
 * (`[resource]/new` et `[resource]/[id]`). Vérifié empiriquement sur Next
 * 16.2.6 : un segment statique sans l'enfant demandé laisse la route dynamique
 * répondre, et `params.resource` vaut bien « emploi-du-temps ».
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HEURE = /^\d{2}:\d{2}$/;

/**
 * Le nombre de présences annoncées par séance de la semaine, pour la grille.
 *
 * Un affichage, pas une décision : une lecture qui échoue ne retire que les
 * compteurs, elle n'emporte pas l'écran du planning (journalisée).
 */
async function presencesParSeance(debut: string, fin: string): Promise<Map<string, number> | undefined> {
  try {
    const parSeance = new Map<string, number>();
    for (const p of await presencesEntre(debut, fin)) {
      parSeance.set(p.occurrenceKey, (parSeance.get(p.occurrenceKey) ?? 0) + 1);
    }
    return parSeance;
  } catch (err) {
    console.error("[emploi-du-temps] presences de la semaine illisibles", err);
    return undefined;
  }
}

/**
 * Les présences annoncées pour UNE séance, sous le nom de la fiche quand le compte
 * est relié (sinon sous le pseudo de l'annonce). Une lecture qui échoue le DIT :
 * « aucune présence » serait un mensonge.
 */
async function presencesDeLaSeance(cle: string): Promise<PresencesSeance> {
  try {
    const [liste, lesFiches] = await Promise.all([presencesPour(cle), fiches()]);
    const nomDe = new Map(lesFiches.filter((f) => f.discordUserId).map((f) => [f.discordUserId as string, f.nom]));
    return liste
      .map((p) => ({ id: p.id, nom: nomDe.get(p.discordUserId) ?? p.discordUsername, sansFiche: !nomDe.has(p.discordUserId) }))
      .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  } catch (err) {
    console.error("[emploi-du-temps] presences de la seance illisibles", err);
    return "illisible";
  }
}

export default async function EmploiDuTempsPage({
  searchParams,
}: {
  searchParams: Promise<{
    semaine?: string;
    seance?: string;
    jour?: string;
    heure?: string;
    photos?: string;
    erreur?: string;
  }>;
}) {
  await requirePermission("emploi-du-temps");

  const { semaine, seance, jour, heure: heureVoulue, photos, erreur } = await searchParams;
  const courante = mondayOf(aujourdHuiIci());
  // Même garde que côté public : la bonne forme ne prouve pas que la date
  // existe, et une date impossible faisait lever `mondayOf`. Derrière
  // `requirePermission`, mais une URL recopiée de travers suffit.
  const monday = lundiDemande(semaine) ?? courante;

  const [jours, creneaux] = await Promise.all([getWeek(monday), getSlots()]);

  // Les présences ne sont montrées qu'à qui a le droit de les voir : cet écran
  // est gardé par « emploi-du-temps », pas par « absences » (le module des
  // présences, clé inchangée). Sans ce contrôle, une permission en ouvrirait une
  // autre par la bande.
  const dates = weekDates(monday);
  const peutVoirPresences = await hasPermission("absences");
  const presences = peutVoirPresences ? await presencesParSeance(dates[0], dates[6]) : undefined;

  // La séance sélectionnée peut avoir disparu — supprimée, ou l'URL vient
  // d'ailleurs. On ignore alors la sélection plutôt que d'ouvrir un panneau vide.
  const selectionnee = seance
    ? jours.flatMap((j) => j.occurrences).find((o) => o.key === seance)
    : undefined;

  const jourAjout =
    !selectionnee && typeof jour === "string" && ISO.test(jour) && dates.includes(jour)
      ? jour
      : undefined;

  const panneauOuvert = Boolean(selectionnee || jourAjout);
  const [fiche, presencesSeance] = await Promise.all([
    selectionnee ? ficheDe(selectionnee.key) : null,
    selectionnee && peutVoirPresences ? presencesDeLaSeance(selectionnee.key) : undefined,
  ]);

  return (
    <div>
      <p className="qp-overline mb-1">Programme</p>
      <h1 className="qp-title text-4xl text-ink">Emploi du temps</h1>
      <p className="mt-2 max-w-3xl text-sm text-mist">
        La grille montre ce qui se passe réellement cette semaine-là. Cliquez une séance pour
        l&apos;annuler ou la déplacer, le « + » d&apos;un jour pour ajouter une activité
        ponctuelle — rien de tout cela ne touche les autres semaines. Le programme qui revient
        chaque semaine se modifie plus bas.
      </p>

      <nav className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/admin/emploi-du-temps?semaine=${addDays(monday, -7)}`}
          className="qp-btn !px-4 !py-1.5"
          scroll={false}
        >
          ← Précédente
        </Link>
        <div className="text-center">
          <p className="qp-title text-xl text-ink">
            Semaine du {monday.slice(8)}/{monday.slice(5, 7)}/{monday.slice(0, 4)}
          </p>
          {monday !== courante && (
            <Link
              href="/admin/emploi-du-temps"
              className="text-xs text-gold-light underline underline-offset-4"
              scroll={false}
            >
              Revenir à cette semaine
            </Link>
          )}
        </div>
        <Link
          href={`/admin/emploi-du-temps?semaine=${addDays(monday, 7)}`}
          className="qp-btn !px-4 !py-1.5"
          scroll={false}
        >
          Suivante →
        </Link>
      </nav>

      {/* Sur téléphone, un panneau ouvert remplace la grille : sans cela il
          naîtrait sous sept sections de jour, hors de l'écran, et le geste
          semblerait sans effet. Sur ordinateur les deux cohabitent. */}
      <div className={`mt-8 ${panneauOuvert ? "hidden md:block" : ""}`}>
        <AdminWeekGrid
          jours={jours}
          semaine={monday}
          selection={selectionnee?.key}
          presences={presences}
        />
      </div>

      {selectionnee ? (
        <PanneauSeance
          // Une autre séance est un autre panneau : sans clé, une section dépliée pour la
          // précédente le restait, et les champs gardaient ses valeurs.
          key={selectionnee.key}
          o={selectionnee}
          semaine={monday}
          fiche={fiche}
          photosRefusees={Number(photos) > 0 ? Number(photos) : undefined}
          // Tableau vide : personne ne s'est annoncé. `undefined` : pas le droit de les voir.
          presences={presencesSeance}
          erreur={erreur}
        />
      ) : jourAjout ? (
        <PanneauAjout
          date={jourAjout}
          semaine={monday}
          heure={typeof heureVoulue === "string" && HEURE.test(heureVoulue) ? heureVoulue : undefined}
          erreur={erreur}
        />
      ) : (
        <p className="mt-8 rounded-xl border border-dashed border-gold/25 p-6 text-center text-sm text-mist">
          Sélectionnez une séance dans la grille pour voir qui vient, la modifier ou y ajouter
          des photos, ou utilisez le « + » d&apos;un jour pour ajouter une activité.
        </p>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
        {CATEGORY_LIST.filter((c) => c.id !== "autre").map((c) => (
          <span key={c.id} className="flex items-center gap-2 text-xs text-mist">
            <span className={`h-2.5 w-2.5 rounded-full ${c.dot}`} aria-hidden />
            {c.label}
          </span>
        ))}
      </div>

      <ProgrammeRecurrent creneaux={creneaux} />

    </div>
  );
}
