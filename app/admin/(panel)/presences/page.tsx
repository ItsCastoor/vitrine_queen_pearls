import type { Metadata } from "next";
import Link from "next/link";
import { hasPermission, requirePermission } from "@/lib/auth/permissions";
import { MOIS, addDays, maintenantIci, mondayOf, type InstantIci } from "@/lib/dates";
import { PRESENCES_REQUISES, SEMAINES_FUTURES_MAX, semaineDemandee, semainesGlissantes } from "@/lib/presences/core";
import { presencesEntre, programmesDesSemaines } from "@/lib/presences/queries";
import {
  chancesEntre,
  excuseesEntre,
  fichesDuSuivi,
  type SemaineExcusee,
} from "@/lib/presences/suivi-queries";
import { messageDe } from "@/lib/messages";
import {
  SEMAINES_DU_TABLEAU,
  bilansDeLaSemaine,
  blocVoisin,
  debutDuTableau,
  debutParDefaut,
  departs,
  fichesEnEssai,
  lignesDuSuivi,
  lignesDuTableau,
  lundisAPartirDe,
  presencesParCompte,
  presencesPendantEssai,
  programmeDe,
  progressionChance,
  semainesDeLEssai,
  type EssaiSuivi,
} from "./calculs";
import { TableauSuivi } from "./TableauSuivi";
import { TableauChances, TableauDeparts, TableauEssais, type ChanceAffichee } from "./PetitsTableaux";
import { VueSemaine } from "./VueSemaine";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Présences" };

/**
 * Le suivi des présences annoncées (depuis octobre 2026 : on annonce ses
 * présences, plus ses absences). Gardé par le module « absences » — la clé n'a pas
 * changé, seul son libellé est devenu « Présences ».
 *
 * Trois vues, choisies par l'URL :
 * - « Tableau » (par défaut) : membres × 8 semaines, comme le tableau papier qui
 *   l'a inspiré, avec à côté les essais, les deuxièmes chances et les départs ;
 *   navigation par blocs de 8 semaines (`?debut=`) ;
 * - « Semaine » (`?vue=semaine&semaine=`) : qui est sous le minimum, et les gestes
 *   de l'administration (excuser, deuxième chance) ;
 * - « Vue d'ensemble » (`?vue=ensemble`) : les 12 dernières semaines, comptes sans
 *   fiche compris.
 *
 * Les LECTURES lèvent, et l'emploi du temps se lit en STRICT : l'écran JUGE qui
 * est sous le minimum, et un programme illisible rendu vide ferait passer chaque
 * semaine pour « sans activité » — ou une séance annulée pour comptée.
 */

type Vue = "tableau" | "semaine" | "ensemble";

const PAGE = "/admin/presences";
const LIEN_COMPTES = "/admin/espace-membres/comptes";
const LIEN_FICHES = "/admin/staff";

const MESSAGES_OK: Record<string, string> = {
  excusee: "Semaine excusée : elle ne compte plus dans l'obligation de ce membre.",
  "deja-excusee":
    "Cette semaine était déjà excusée : son motif d'origine est conservé. Pour le changer, retirez l'excuse puis excusez de nouveau.",
  "excuse-retiree": "Excuse retirée : la semaine compte de nouveau dans l'obligation.",
  "chance-donnee": "Deuxième chance donnée : sa progression s'affiche dans le tableau.",
  "deja-chance": "Cette deuxième chance avait déjà été donnée : rien n'a changé.",
  "chance-retiree": "Deuxième chance retirée.",
};

const MESSAGES_ERREUR: Record<string, string> = {
  fiche: "Cette fiche est introuvable ou désactivée (partie du club ?). Rien n'a été enregistré.",
  semaine: "Semaine illisible, ou trop éloignée de la semaine en cours. Rien n'a été enregistré.",
  "semaine-passee":
    "Cette semaine est déjà terminée : une deuxième chance se donne pour la semaine en cours ou une semaine à venir. Rien n'a été enregistré.",
  "plus-d-excuse": "Cette semaine n'était plus excusée (retirée entre-temps, depuis un autre onglet ?). Rien n'a changé.",
  "plus-de-chance": "Cette deuxième chance n'existait plus (retirée entre-temps, depuis un autre onglet ?). Rien n'a changé.",
  base: "La base n'a pas répondu : rien n'a été enregistré. Réessayez dans un instant.",
};

/** Les semaines excusées, par fiche, et leur motif par `<fiche>|<lundi>`. */
function indexerExcuses(excusees: readonly SemaineExcusee[]) {
  const parFiche = new Map<number, Set<string>>();
  const motifs = new Map<string, string | null>();
  for (const e of excusees) {
    parFiche.set(e.staffId, (parFiche.get(e.staffId) ?? new Set()).add(e.lundi));
    motifs.set(`${e.staffId}|${e.lundi}`, e.motif);
  }
  return { parFiche, motifs };
}

function Onglet({ actif, href, children }: { actif: boolean; href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={actif ? "page" : undefined}
      className={`rounded-full border px-4 py-1.5 text-xs transition ${
        actif
          ? "border-gold-bright bg-gold/15 text-gold-light"
          : "border-gold/30 text-mist hover:border-gold hover:text-ink"
      }`}
    >
      {children}
    </Link>
  );
}

export default async function PresencesPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string; semaine?: string; debut?: string; ok?: string; erreur?: string }>;
}) {
  await requirePermission("absences");

  const { vue: vueBrute, semaine: semaineBrute, debut: debutBrut, ok, erreur } = await searchParams;
  const vue: Vue = vueBrute === "semaine" ? "semaine" : vueBrute === "ensemble" ? "ensemble" : "tableau";
  // Un seul instant pour tout l'écran : lire l'heure deux fois pourrait franchir minuit.
  const maintenant = maintenantIci();
  const aujourdHui = maintenant.date;
  const courant = mondayOf(aujourdHui);
  // Les liens vers « Équipe & membres » (fiches, comptes Discord) ne sont montrés
  // qu'à qui peut l'ouvrir : un lien qui éjecte vers /admin est pire que pas de lien.
  const peutVoirFiches = await hasPermission("staff");
  const lienComptes = peutVoirFiches ? LIEN_COMPTES : null;
  const lienFiches = peutVoirFiches ? LIEN_FICHES : null;

  const messageErreur = messageDe(MESSAGES_ERREUR, erreur);
  const messageOk = messageErreur ? null : messageDe(MESSAGES_OK, ok);

  return (
    <div>
      <p className="qp-overline mb-1">Suivi</p>
      <h1 className="qp-title text-4xl text-ink">Présences</h1>
      <p className="mt-2 max-w-3xl text-sm text-mist">
        {`Chaque membre annonce, sur le site (espace membre) ou sur Discord, les activités de l'emploi du temps auxquelles elle vient. L'obligation : au moins ${PRESENCES_REQUISES} activités par semaine, du lundi au dimanche. `}
        {"Rien ne se saisit ici, sauf les exceptions de la vue « Semaine » : excuser une semaine, donner une deuxième chance. L'arrivée, la période d'essai et le départ se règlent sur la fiche de chaque membre"}
        {lienFiches ? (
          <>
            {" ("}
            <Link href={lienFiches} className="text-gold-light underline underline-offset-2 hover:text-gold-bright">
              Équipe & membres
            </Link>
            {")."}
          </>
        ) : (
          " (Équipe & membres)."
        )}
      </p>

      <nav aria-label="Vues des présences" className="mt-6 flex flex-wrap gap-2">
        <Onglet actif={vue === "tableau"} href={PAGE}>
          Tableau
        </Onglet>
        <Onglet actif={vue === "semaine"} href={`${PAGE}?vue=semaine`}>
          Semaine
        </Onglet>
        <Onglet actif={vue === "ensemble"} href={`${PAGE}?vue=ensemble`}>
          Vue d&apos;ensemble
        </Onglet>
      </nav>

      {messageErreur && (
        <p role="alert" className="mt-6 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
          {messageErreur}
        </p>
      )}
      {messageOk && (
        <p role="status" className="mt-6 rounded-lg border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-gold-light">
          {messageOk}
        </p>
      )}

      {vue === "tableau" && (
        <VueTableau
          debutBrut={debutBrut}
          aujourdHui={aujourdHui}
          courant={courant}
          maintenant={maintenant}
          liens={{ comptes: lienComptes, fiches: lienFiches }}
        />
      )}
      {vue === "ensemble" && <VueEnsemble aujourdHui={aujourdHui} liens={{ comptes: lienComptes, fiches: lienFiches }} />}
      {vue === "semaine" && (
        <ChargerSemaine
          semaineBrute={semaineBrute}
          aujourdHui={aujourdHui}
          courant={courant}
          maintenant={maintenant}
          liens={{ comptes: lienComptes, fiches: lienFiches }}
        />
      )}
    </div>
  );
}

/** Les liens vers les onglets de « Équipe & membres », `null` sans le module `staff`. */
interface Liens {
  comptes: string | null;
  fiches: string | null;
}

/* ─── Tableau (par défaut) ────────────────────────────────────────────────── */

async function VueTableau({
  debutBrut,
  aujourdHui,
  courant,
  maintenant,
  liens,
}: {
  debutBrut: string | undefined;
  aujourdHui: string;
  courant: string;
  maintenant: InstantIci;
  liens: Liens;
}) {
  const debut = debutDuTableau(debutBrut, aujourdHui);
  const lundis = lundisAPartirDe(debut, SEMAINES_DU_TABLEAU);
  const dernier = lundis[lundis.length - 1];
  // Les deuxièmes chances montrées : celles de la période, et toutes celles qui ne
  // sont pas encore jugées — une chance donnée pour la semaine prochaine ne doit pas
  // disparaître parce qu'on regarde une période passée.
  const finDesAnnonces = addDays(courant, 7 * SEMAINES_FUTURES_MAX);
  const [toutes, excusees, chancesLues] = await Promise.all([
    fichesDuSuivi(),
    excuseesEntre(debut, dernier),
    chancesEntre(debut < courant ? debut : courant, dernier > finDesAnnonces ? dernier : finDesAnnonces),
  ]);
  const actives = new Map(toutes.filter((f) => f.active).map((f) => [f.id, f]));
  const chances = chancesLues
    .filter((c) => actives.has(c.staffId) && ((c.lundi >= debut && c.lundi <= dernier) || c.lundi >= courant))
    .sort((a, b) => b.lundi.localeCompare(a.lundi));
  const essais = fichesEnEssai(toutes, aujourdHui);

  const semaines = [
    ...new Set([...lundis, ...chances.map((c) => c.lundi), ...essais.flatMap((e) => semainesDeLEssai(e.fiche, aujourdHui))]),
  ].sort();
  const [programmes, presences] = await Promise.all([
    programmesDesSemaines(semaines),
    presencesEntre(semaines[0], addDays(semaines[semaines.length - 1], 6)),
  ]);
  const parCompte = presencesParCompte(presences);
  const presencesDe = (compte: string | null) => (compte && parCompte.get(compte)) || [];
  const { parFiche, motifs } = indexerExcuses(excusees);

  // Les fiches actives seulement : un compte sans fiche n'a pas d'obligation (il
  // figure dans la vue d'ensemble). On le signale, pour qu'il ne passe pas inaperçu.
  const lignes = lignesDuTableau({
    lignes: lignesDuSuivi(toutes, []),
    lundis,
    aujourdHui,
    excuses: parFiche,
    programmes,
    parCompte,
  });
  const finPeriode = addDays(dernier, 6);
  const sansFiche = lignesDuSuivi(
    toutes,
    presences.filter((p) => p.date >= debut && p.date <= finPeriode),
  ).filter((l) => !l.fiche).length;

  const listeEssais: EssaiSuivi[] = essais.map((e) => {
    const r = presencesPendantEssai(e.fiche, presencesDe(e.fiche.discordUserId), programmes, maintenant);
    return {
      fiche: e.fiche,
      enCours: e.enCours,
      faites: r?.faites ?? null,
      aVenir: r?.aVenir ?? null,
      depuis: r?.depuis ?? null,
      horsBorne: r?.horsBorne ?? false,
    };
  });
  const listeChances: ChanceAffichee[] = chances.map((c) => {
    const fiche = actives.get(c.staffId)!;
    return {
      staffId: c.staffId,
      nom: fiche.nom,
      lundi: c.lundi,
      progression: progressionChance(c.lundi, programmeDe(programmes, c.lundi), presencesDe(fiche.discordUserId), maintenant),
    };
  });
  const { recalees, quittees } = departs(toutes);

  const vers = (l: string | null) => (l ? `${PAGE}?debut=${l}` : null);
  const precedent = vers(blocVoisin(debut, -1, aujourdHui));
  const suivant = vers(blocVoisin(debut, 1, aujourdHui));
  const nav = "qp-btn !px-4 !py-1.5 !text-xs";

  return (
    <div className="mt-6">
      <nav aria-label="Périodes" className="flex flex-wrap items-center justify-between gap-3">
        {precedent ? (
          <Link href={precedent} scroll={false} className={nav}>
            ← 8 semaines avant
          </Link>
        ) : (
          <span />
        )}
        <div className="text-center">
          <h2 className="qp-title text-2xl text-ink">{`Du ${dateLongue(debut)} au ${dateLongue(finPeriode)}`}</h2>
          {debut !== debutParDefaut(aujourdHui) && (
            <Link href={PAGE} scroll={false} className="text-xs text-gold-light underline underline-offset-4">
              Revenir à la période en cours
            </Link>
          )}
        </div>
        {suivant ? (
          <Link href={suivant} scroll={false} className={nav}>
            8 semaines après →
          </Link>
        ) : (
          <span />
        )}
      </nav>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="min-w-0">
          <p className="qp-overline mb-3">{`Membres : ${lignes.length}`}</p>
          <TableauSuivi
            lignes={lignes}
            lundis={lundis}
            motifs={motifs}
            lienComptes={liens.comptes}
            lienFiches={liens.fiches}
            legende={`Activités par membre et par semaine, du ${dateLongue(debut)} au ${dateLongue(finPeriode)}`}
          />
          {sansFiche > 0 && (
            <p className="mt-4 rounded-lg border border-gold/25 px-4 py-3 text-sm text-mist">
              {`${sansFiche} compte${sansFiche > 1 ? "s" : ""} Discord ${sansFiche > 1 ? "ont" : "a"} annoncé des présences sur la période sans être relié${sansFiche > 1 ? "s" : ""} à une fiche active : voir la `}
              <Link href={`${PAGE}?vue=ensemble`} className="text-gold-light underline underline-offset-2">
                vue d&apos;ensemble
              </Link>
              {liens.comptes && (
                <>
                  {", et les "}
                  <Link href={liens.comptes} className="text-gold-light underline underline-offset-2">
                    comptes Discord
                  </Link>
                </>
              )}
              .
            </p>
          )}
        </section>

        <aside className="space-y-4" aria-label="Essais, deuxièmes chances et départs">
          <TableauEssais essais={listeEssais} />
          <TableauChances chances={listeChances} />
          <TableauDeparts titre="Recalées" fiches={recalees} />
          <TableauDeparts titre="Ont quitté" fiches={quittees} />
        </aside>
      </div>
    </div>
  );
}

/** « 2 novembre 2026 ». */
function dateLongue(iso: string): string {
  const [a, m, j] = iso.split("-").map(Number);
  return `${j === 1 ? "1er" : j} ${MOIS[m - 1]} ${a}`;
}

/* ─── Vue d'ensemble ──────────────────────────────────────────────────────── */

async function VueEnsemble({ aujourdHui, liens }: { aujourdHui: string; liens: Liens }) {
  const lundis = semainesGlissantes(aujourdHui, 12);
  const debut = lundis[0];
  const fin = addDays(lundis[lundis.length - 1], 6);
  const [toutes, excusees, programmes, presences] = await Promise.all([
    fichesDuSuivi(),
    excuseesEntre(debut, lundis[lundis.length - 1]),
    programmesDesSemaines(lundis),
    presencesEntre(debut, fin),
  ]);
  const { parFiche, motifs } = indexerExcuses(excusees);
  const lignes = lignesDuTableau({
    lignes: lignesDuSuivi(toutes, presences),
    lundis,
    aujourdHui,
    excuses: parFiche,
    programmes,
    parCompte: presencesParCompte(presences),
  });

  return (
    <section className="mt-6">
      <h2 className="qp-title text-2xl text-ink">Les 12 dernières semaines</h2>
      <p className="mt-1 max-w-3xl text-sm text-mist">
        Les membres dans l&apos;ordre du site, puis les comptes Discord qui ont annoncé des présences sans fiche active
        (sous leur dernier pseudo) : sans fiche, ni arrivée ni excuse ne s&apos;appliquent.
      </p>
      <div className="mt-4">
        <TableauSuivi
          lignes={lignes}
          lundis={lundis}
          motifs={motifs}
          lienComptes={liens.comptes}
          lienFiches={liens.fiches}
          legende={`Activités par membre et par semaine, du ${dateLongue(debut)} au ${dateLongue(fin)}`}
        />
      </div>
    </section>
  );
}

/* ─── Semaine ─────────────────────────────────────────────────────────────── */

async function ChargerSemaine({
  semaineBrute,
  aujourdHui,
  courant,
  maintenant,
  liens,
}: {
  semaineBrute: string | undefined;
  aujourdHui: string;
  courant: string;
  maintenant: InstantIci;
  liens: Liens;
}) {
  const lundi = semaineDemandee(semaineBrute, aujourdHui);
  const suivante = addDays(lundi, 7);
  const [toutes, excusees, chances, programmes, presences] = await Promise.all([
    fichesDuSuivi(),
    excuseesEntre(lundi, lundi),
    chancesEntre(lundi, suivante),
    programmesDesSemaines([lundi]),
    presencesEntre(lundi, addDays(lundi, 6)),
  ]);
  const programme = programmeDe(programmes, lundi);
  const parCompte = presencesParCompte(presences);
  const actives = new Map(toutes.filter((f) => f.active).map((f) => [f.id, f]));
  const excuses = new Map(excusees.map((e) => [e.staffId, e.motif]));

  // Une semaine voisine n'a de lien que dans les bornes : `semaineDemandee`
  // ramènerait sinon à la semaine courante, et le bouton mentirait.
  const voisine = (l: string) => (semaineDemandee(l, aujourdHui) === l ? `${PAGE}?vue=semaine&semaine=${l}` : null);

  return (
    <VueSemaine
      d={{
        lundi,
        activites: programme.activites,
        bilans: bilansDeLaSemaine({
          lignes: lignesDuSuivi(toutes, presences),
          lundi,
          aujourdHui,
          programme,
          presences: parCompte,
          excusees: new Set(excuses.keys()),
        }),
        excuses,
        chances: new Map(
          chances
            .filter((c) => c.lundi === lundi && actives.has(c.staffId))
            .map((c) => {
              const compte = actives.get(c.staffId)!.discordUserId;
              return [c.staffId, progressionChance(lundi, programme, (compte && parCompte.get(compte)) || [], maintenant)];
            }),
        ),
        chancesSuivantes: new Set(chances.filter((c) => c.lundi === suivante).map((c) => c.staffId)),
        peutDonnerChance: suivante >= courant && semaineDemandee(suivante, aujourdHui) === suivante,
        lienComptes: liens.comptes,
        lienFiches: liens.fiches,
        navigation: {
          precedente: voisine(addDays(lundi, -7)),
          suivante: voisine(suivante),
          courante: lundi !== courant ? `${PAGE}?vue=semaine` : null,
        },
      }}
    />
  );
}
