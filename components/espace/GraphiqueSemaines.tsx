import { PRESENCES_REQUISES } from "@/lib/presences/core";
import { bilanDesBarres, hautDeLEchelle, type BarreSemaine, type EtatBarre } from "@/lib/membre/graphiques";

/**
 * Les présences des dernières semaines, en barres, avec la ligne du minimum.
 *
 * Sans JavaScript : la bulle est un `title`, et un tableau masqué donne les mêmes
 * chiffres aux lecteurs d'écran. Chaque barre porte son chiffre : aucune
 * graduation n'est nécessaire, seule la ligne du minimum est nommée.
 *
 * Les mêmes verdicts, les mêmes couleurs et la même unité (des activités) que le
 * tableau de l'admin : ✓ sur l'accent quand le minimum est atteint, ✗ sur la teinte
 * `danger` pour une semaine terminée en dessous, rien de jugé pour la semaine en
 * cours. Une semaine NON exigée (avant l'arrivée, d'arrivée, excusée, moins de 2
 * activités au programme) est une barre creuse, avec son mot sous la date : ni
 * teinte d'erreur, ni « en dessous du minimum ». La couleur ne porte jamais seule
 * l'information. Les couleurs viennent des jetons de la charte, aucune valeur
 * écrite ici.
 */

const activiteS = (n: number) => `${n} activité${n > 1 ? "s" : ""}`;
const semaineS = (n: number) => `${n} semaine${n > 1 ? "s" : ""}`;

const BARRE: Record<EtatBarre, string> = {
  atteint: "bg-gold",
  manque: "bg-danger",
  "a-completer": "bg-mist/60",
  "non-exigee": "border border-b-0 border-dashed border-mist/50",
};

const CHIFFRE: Record<EtatBarre, string> = {
  atteint: "text-ink",
  manque: "font-medium text-danger",
  "a-completer": "text-mist",
  "non-exigee": "text-mist",
};

const SIGNE: Record<EtatBarre, string> = { atteint: "✓", manque: "✗", "a-completer": "", "non-exigee": "" };

/** L'état d'une barre en toutes lettres : la bulle et le tableau masqué. */
function enMots(b: BarreSemaine): string {
  switch (b.etat) {
    case "atteint":
      return b.enCours ? "minimum déjà atteint" : "minimum atteint";
    case "manque":
      return "en dessous du minimum";
    case "a-completer":
      return "en cours, minimum pas encore atteint";
    case "non-exigee":
      return b.mot ?? "semaine non exigée";
  }
}

export function GraphiqueSemaines({ barres }: { barres: readonly BarreSemaine[] }) {
  const haut = hautDeLEchelle(barres);
  const hauteur = (n: number) => `${(n / haut) * 100}%`;
  const { atteintes, exigees, nonExigees } = bilanDesBarres(barres);
  const enCoursExigee = barres.some((b) => b.enCours && b.etat !== "non-exigee");

  const raisons = `avant ton arrivée, semaine d'arrivée, semaine excusée ou moins de ${PRESENCES_REQUISES} activités au programme`;
  const resume =
    exigees === 0
      ? `Les ${barres.length} dernières semaines : aucune ne t'était encore exigée (${raisons}).`
      : `Les ${barres.length} dernières semaines : minimum de ${PRESENCES_REQUISES} atteint ${semaineS(atteintes)} sur ${exigees} exigée${exigees > 1 ? "s" : ""}${enCoursExigee ? ", semaine en cours comprise" : ""}.`;
  const nonExigeesEnMots =
    exigees === 0 || nonExigees === 0
      ? ""
      : ` ${nonExigees === 1 ? "Une semaine n'était" : `${nonExigees} semaines n'étaient`} pas exigée${nonExigees > 1 ? "s" : ""} (${raisons}) : ${nonExigees > 1 ? "elles n'entrent" : "elle n'entre"} pas dans ce total.`;

  return (
    <>
      <p className="text-sm leading-relaxed text-mist">
        {`${resume}${nonExigeesEnMots} La semaine en cours compte aussi les activités à venir où tu as dit venir.`}
      </p>

      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-mist">
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-3 rounded-sm bg-gold" />
          Minimum atteint (✓)
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-3 rounded-sm bg-danger" />
          Semaine terminée en dessous du minimum (✗)
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-3 rounded-sm bg-mist/60" />
          En cours, pas encore au minimum
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-3 rounded-sm border border-dashed border-mist/50" />
          Non exigée (le mot sous la date dit pourquoi)
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-px w-4 bg-gold-light" />
          {`Minimum : ${PRESENCES_REQUISES} activités par semaine`}
        </li>
      </ul>

      {/* `minmax(0,1fr)` et non `1fr` : la colonne d'un `1fr` ne descend pas sous le contenu
          de ses cellules, et douze dates en `nowrap` (même masquées, `invisible` garde sa
          place) la rendaient plus large que le panneau sur téléphone. */}
      <div aria-hidden className="mt-4 grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2">
        {/* La graduation unique : le minimum, à la hauteur de sa ligne. */}
        <div className="relative h-52 pt-6">
          <div className="relative h-full">
            <span
              className="absolute right-0 translate-y-1/2 text-[0.65rem] leading-none text-gold-light"
              style={{ bottom: hauteur(PRESENCES_REQUISES) }}
            >
              {`min ${PRESENCES_REQUISES}`}
            </span>
          </div>
        </div>

        <div className="relative h-52 pt-6">
          <div className="relative flex h-full items-end gap-1 border-b border-mist/40 sm:gap-2">
            <div
              className="absolute inset-x-0 border-t border-gold-light/70"
              style={{ bottom: hauteur(PRESENCES_REQUISES) }}
            />
            {barres.map((b) => (
              <div
                key={b.lundi}
                title={`Semaine ${b.libelle} : ${activiteS(b.compte)} — ${enMots(b)}`}
                className="relative flex h-full min-w-0 flex-1 items-end justify-center"
              >
                <div
                  className={`relative w-full max-w-6 rounded-t ${BARRE[b.etat]}`}
                  style={{ height: hauteur(b.compte) }}
                >
                  <span
                    className={`absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap text-xs tabular-nums ${CHIFFRE[b.etat]}`}
                  >
                    {b.compte}
                    {SIGNE[b.etat]}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div />
        <div className="mt-2 flex gap-1 sm:gap-2">
          {barres.map((b, i) => (
            <div
              key={b.lundi}
              className={`min-w-0 flex-1 text-center text-[0.6rem] leading-tight sm:text-xs ${
                b.enCours ? "font-semibold text-ink" : "text-mist"
              }`}
            >
              {/* Sur téléphone, une DATE sur deux, en partant de la semaine en cours : douze
                  dates ne tiennent pas côte à côte. Le repère, lui, reste de toutes les
                  colonnes : « excusée » ou « arrivée » masqué une semaine sur deux laissait
                  une barre creuse sans son mot, que la bulle ne donne pas au doigt. */}
              <span
                className={`block whitespace-nowrap ${(barres.length - 1 - i) % 2 === 1 ? "invisible sm:visible" : ""}`}
              >
                {b.court}
              </span>
              {/* Sous `sm`, une colonne fait ~19 px : « avant » en ligne déborderait sur la
                  voisine (onze « avant » d'affilée pour une recrue, illisibles). Écrit à la
                  verticale, chaque mot reste dans sa colonne ; le conteneur flex le centre. */}
              {b.repere && (
                <div className="mt-0.5 flex justify-center sm:mt-0 sm:block">
                  <span className="block whitespace-nowrap font-normal text-mist [writing-mode:vertical-rl] sm:[writing-mode:horizontal-tb]">
                    {b.repere}
                  </span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Le `sr-only` va sur un conteneur, pas sur la table : `overflow: hidden` ne s'applique pas à
          un tableau, et son contenu en `nowrap` (le style de `sr-only`) allongeait la page de
          plus de 300 px sur téléphone, d'où un défilement horizontal. */}
      <div className="sr-only">
        <table>
          <caption>{`Mes présences par semaine, sur les ${barres.length} dernières semaines (minimum : ${PRESENCES_REQUISES} activités)`}</caption>
          <thead>
            <tr>
              <th scope="col">Semaine</th>
              <th scope="col">Activités</th>
              <th scope="col">État</th>
            </tr>
          </thead>
          <tbody>
            {barres.map((b) => (
              <tr key={b.lundi}>
                <th scope="row">{`${b.libelle}${b.enCours ? " (en cours)" : ""}`}</th>
                <td>{b.compte}</td>
                <td>{enMots(b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
