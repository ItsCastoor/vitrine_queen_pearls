import Link from "next/link";
import { libelleSemaine } from "@/lib/dates";
import { PRESENCES_REQUISES } from "@/lib/presences/core";
import type { CaseSemaine, SuiviMembre } from "@/lib/presences/suivi";
import type { LigneSuivi } from "./calculs";

/**
 * Le tableau membres × semaines : dans chaque case le nombre d'activités, comme le
 * tableau papier qui l'a inspiré (« arrivée », « abs », total, noms en évidence).
 *
 * Sans JavaScript. La couleur ne porte jamais seule l'information : une semaine
 * sous le minimum a sa teinte ET un « ✗ », une semaine remplie un « ✓ », et chaque
 * case dit en toutes lettres ce qu'elle montre aux lecteurs d'écran.
 */

export interface LigneDuTableau {
  ligne: LigneSuivi;
  suivi: SuiviMembre;
  /** En période d'essai aujourd'hui. */
  enEssai: boolean;
}

/** « 03.08 » : la colonne « Semaine 03.08 » du tableau d'origine. */
function jourMois(lundi: string): string {
  return `${lundi.slice(8)}.${lundi.slice(5, 7)}`;
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/**
 * Une case. `juger` est faux pour un compte sans fiche active : il n'a pas
 * d'obligation, ses cases disent ce qu'il a annoncé sans ✓ ni ✗.
 */
function Case({ c, motif, juger }: { c: CaseSemaine; motif: string | null | undefined; juger: boolean }) {
  const base = "px-2 py-2 text-center tabular-nums";
  if (!juger && (c.statut === "jugee" || c.statut === "en-cours")) {
    return (
      <td className={base}>
        <span className="text-ink">{c.compte}</span>
        <span className="sr-only">{` ${c.compte > 1 ? "activités annoncées" : "activité annoncée"}, sans obligation`}</span>
      </td>
    );
  }
  switch (c.statut) {
    case "avant":
      return (
        <td className={base}>
          <span className="sr-only">pas encore arrivée</span>
        </td>
      );
    case "arrivee":
      return (
        <td className={base}>
          <span className="block text-[10px] uppercase tracking-wider text-gold-light">arrivée</span>
          <span className="text-ink">{c.compte}</span>
          <span className="sr-only"> : semaine d&apos;arrivée, non exigée</span>
        </td>
      );
    case "excusee":
      return (
        <td className={base} title={motif ? `Excusée : ${motif}` : "Semaine excusée"}>
          <span className="text-xs uppercase tracking-wider text-mist">abs</span>
          <span className="sr-only">{motif ? ` : semaine excusée (${motif})` : " : semaine excusée"}</span>
        </td>
      );
    case "sans-activite":
      return (
        <td className={base} title="Moins de 2 activités au programme : semaine non exigée">
          <span className="text-mist">–</span>
          <span className="sr-only">pas assez d&apos;activités au programme, semaine non exigée</span>
        </td>
      );
    case "a-venir":
      return (
        <td className={base}>
          <span className="text-mist">{c.compte > 0 ? c.compte : "·"}</span>
          <span className="sr-only">{` : à venir, ${pluriel(c.compte, "activité")} annoncée${c.compte > 1 ? "s" : ""}`}</span>
        </td>
      );
    case "en-cours":
      return (
        <td className={base}>
          <span className="text-ink">{c.compte}</span>
          <span className="block text-[10px] uppercase tracking-wider text-mist">en cours</span>
        </td>
      );
    case "jugee":
      return c.atteint ? (
        <td className={base}>
          <span className="text-ink">{c.compte}</span>{" "}
          <span aria-hidden className="text-gold-light">✓</span>
          <span className="sr-only"> : minimum atteint</span>
        </td>
      ) : (
        <td className={`${base} bg-danger/10`}>
          <span className="font-medium text-danger">{c.compte}</span>{" "}
          <span aria-hidden className="text-danger">✗</span>
          <span className="sr-only"> : sous le minimum</span>
        </td>
      );
  }
}

function NomDeLigne({ l, lienComptes }: { l: LigneDuTableau; lienComptes: string | null }) {
  const { ligne, suivi, enEssai } = l;
  // Seule une fiche a une obligation : un compte sans fiche n'est jamais « en défaut ».
  const alerte = !!ligne.fiche && suivi.manquees > 0;
  return (
    <th
      scope="row"
      className="sticky left-0 z-10 min-w-44 bg-night px-3 py-2 text-left align-top font-normal"
    >
      <span className={`qp-title text-base ${alerte ? "text-danger" : "text-ink"}`}>{ligne.nom}</span>
      {enEssai && (
        <span className="ml-2 rounded-full border border-gold/50 px-2 py-0.5 text-[10px] uppercase tracking-wider text-gold-light">
          essai
        </span>
      )}
      {alerte && (
        <span className="block text-[11px] text-danger">
          <span aria-hidden>✗ </span>
          {`${pluriel(suivi.manquees, "semaine")} sous le minimum`}
        </span>
      )}
      {ligne.fiche && !ligne.discordUserId && (
        <span className="block text-[11px] text-mist">
          {lienComptes ? (
            <Link href={lienComptes} className="underline underline-offset-2 hover:text-ink">
              compte non relié
            </Link>
          ) : (
            "compte non relié"
          )}
          {" — elle ne peut pas s'annoncer"}
        </span>
      )}
      {ligne.note === "sans-fiche" && <span className="block text-[11px] text-mist">compte sans fiche</span>}
      {ligne.note === "fiche-desactivee" && <span className="block text-[11px] text-mist">fiche désactivée</span>}
    </th>
  );
}

/**
 * L'état vide des vues du suivi : aucune fiche active (après la remise à zéro, ou
 * avant les premières admissions). Le lien n'est montré qu'avec le module `staff`.
 */
export function AucuneFiche({ lienFiches }: { lienFiches: string | null }) {
  return (
    <p className="mt-6 rounded-xl border border-dashed border-gold/25 p-8 text-center text-sm text-mist">
      {"Aucune fiche active dans "}
      {lienFiches ? (
        <Link href={lienFiches} className="text-gold-light underline underline-offset-2 hover:text-gold-bright">
          « Équipe & membres »
        </Link>
      ) : (
        "« Équipe & membres »"
      )}
      {" : personne n'a encore d'obligation de présence."}
    </p>
  );
}

export function TableauSuivi({
  lignes,
  lundis,
  motifs,
  lienComptes,
  lienFiches,
  legende,
}: {
  lignes: LigneDuTableau[];
  lundis: string[];
  /** Le motif de chaque semaine excusée, par `<id de fiche>|<lundi>`. */
  motifs: ReadonlyMap<string, string | null>;
  lienComptes: string | null;
  /** « Équipe & membres », pour qui a le module `staff` ; `null` sinon. */
  lienFiches: string | null;
  /** Le titre du tableau, pour les lecteurs d'écran. */
  legende: string;
}) {
  if (lignes.length === 0) return <AucuneFiche lienFiches={lienFiches} />;

  return (
    <div>
      <div className="overflow-x-auto rounded-xl border border-gold/20">
        <table className="w-full min-w-[40rem] border-collapse text-sm">
          <caption className="sr-only">{legende}</caption>
          <thead>
            <tr className="border-b border-gold/25 text-mist">
              <th scope="col" className="sticky left-0 z-10 bg-night px-3 py-2 text-left text-xs font-normal uppercase tracking-wider">
                Membre
              </th>
              {lundis.map((l) => (
                <th key={l} scope="col" className="px-2 py-2 text-center font-normal" title={`Semaine ${libelleSemaine(l)}`}>
                  <span className="block text-[10px] uppercase tracking-wider">Semaine</span>
                  <span className="text-ink tabular-nums">{jourMois(l)}</span>
                  <span className="sr-only">{` (${libelleSemaine(l)})`}</span>
                </th>
              ))}
              <th scope="col" className="px-3 py-2 text-center text-xs font-normal uppercase tracking-wider">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.ligne.cle} className="border-b border-gold/10 last:border-b-0">
                <NomDeLigne l={l} lienComptes={lienComptes} />
                {l.suivi.cases.map((c) => (
                  <Case
                    key={c.lundi}
                    c={c}
                    juger={!!l.ligne.fiche}
                    motif={l.ligne.fiche ? motifs.get(`${l.ligne.fiche.id}|${c.lundi}`) : undefined}
                  />
                ))}
                <td className="whitespace-nowrap px-3 py-2 text-center tabular-nums text-ink">
                  {!l.ligne.fiche
                    ? l.suivi.cases.reduce((n, c) => n + c.compte, 0)
                    : l.suivi.attendu > 0
                      ? `${l.suivi.total} / ${l.suivi.attendu}`
                      : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-mist">
        <li>
          <span className="text-gold-light">✓</span> {PRESENCES_REQUISES} activités ou plus
        </li>
        <li>
          <span className="text-danger">✗</span> sous le minimum
        </li>
        <li>
          <span className="uppercase text-gold-light">arrivée</span>
          {" semaine d'arrivée, non exigée"}
        </li>
        <li>
          <span className="uppercase">abs</span> semaine excusée
        </li>
        <li>– moins de {PRESENCES_REQUISES} activités au programme</li>
        <li>· à venir</li>
        <li>Total : présences / attendues, sur les semaines exigées (en cours comprise) ; pour un compte sans fiche, ses présences annoncées</li>
      </ul>
    </div>
  );
}
