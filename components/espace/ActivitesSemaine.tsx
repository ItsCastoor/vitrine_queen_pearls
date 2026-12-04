import Link from "next/link";
import { libelleJour, type InstantIci } from "@/lib/dates";
import { libelleActivite, phraseRepos, type LigneActivite, type SemaineDuMembre } from "@/lib/membre/regles";
import { category } from "@/lib/schedule/categories";
import type { Occurrence } from "@/lib/schedule/core";
import { plage } from "@/lib/schedule/layout";
import { BoutonPresence } from "./BoutonPresence";

/**
 * Les activités de la semaine, jour par jour, chacune avec ce que la personne peut
 * encore en faire — les lignes de `semaineDuMembre`, tirées du même bilan que le
 * compteur, pour que la liste et le compteur disent la même chose.
 *
 * - au programme : « Je viens » / « Je ne viens plus » tant qu'elle n'a pas
 *   commencé, puis verrouillée (« ✓ Tu étais là » / « — »), dans le MÊME composant
 *   (`BoutonPresence`) pour qu'un refus survive au verrouillage ;
 * - annulée : dite comme telle, sans bouton. Si la personne s'y était annoncée, on
 *   le lui dit : cette présence ne compte plus (elle recompterait si la séance
 *   était rétablie, d'où l'on ne l'efface pas) ;
 * - passée en « Repos » alors qu'elle s'y était annoncée : sans bouton, et l'on dit
 *   si sa présence compte encore (`phraseRepos` : pour le jour même, elle ne le tranche
 *   pas, le passé ne se figeant qu'au jour suivant). Un Repos sans annonce ne s'affiche
 *   pas — ce n'est pas une activité, il recevait un « Je viens » que l'action refusait
 *   sans fin. Un Repos ANNULÉ non plus, sauf pour une présence annoncée ;
 * - retirée du programme depuis, un jour passé où elle était là : elle compte
 *   encore (passé figé), donc elle s'affiche.
 */

function Titre({ o, barre = false }: { o: Occurrence; barre?: boolean }) {
  const titre = o.title.trim() || "Activité";
  const cat = category(o.category);
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="text-sm tabular-nums text-mist">{plage(o)}</span>
        {o.eventSlug && !barre ? (
          <Link
            href={`/evenements/${o.eventSlug}`}
            className="font-serif text-lg text-ink underline decoration-gold/40 underline-offset-4 hover:decoration-gold-bright"
          >
            {titre}
          </Link>
        ) : (
          <span className={`font-serif text-lg ${barre ? "text-mist line-through" : "text-ink"}`}>{titre}</span>
        )}
      </p>
      <p className="mt-1 flex items-center gap-2 text-xs text-mist">
        <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${cat.dot}`} />
        {cat.label}
      </p>
    </div>
  );
}

function TuEtaisLa() {
  return (
    <p className="text-sm text-gold-light">
      <span aria-hidden>✓ </span>Tu étais là
    </p>
  );
}

const carte = "flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl border p-4";

function Ligne({ l, lundi, aujourdHui }: { l: LigneActivite; lundi: string; aujourdHui: string }) {
  switch (l.genre) {
    case "activite":
      return (
        <li className={`${carte} border-gold/20 bg-night-deep/40`}>
          <Titre o={l.o} />
          <div className="shrink-0">
            <BoutonPresence
              cle={l.o.key}
              semaine={lundi}
              annoncee={l.annoncee}
              commencee={l.commencee}
              libelle={libelleActivite(l.o)}
            />
          </div>
        </li>
      );
    case "annulee":
      return (
        <li className={`${carte} border-mist/20 bg-night-deep/20`}>
          <div className="min-w-0">
            <Titre o={l.o} barre />
            <p className="mt-2 text-sm text-danger">
              {`Annulée${l.o.reason ? ` — ${l.o.reason}` : ""}`}
              {l.annoncee && <span className="block text-mist">Tu avais dit venir : cette présence ne compte plus.</span>}
            </p>
          </div>
        </li>
      );
    case "repos":
      return (
        <li className={`${carte} border-mist/20 bg-night-deep/20`}>
          <div className="min-w-0">
            <Titre o={l.o} barre={!l.compte} />
            <p className="mt-2 text-sm text-mist">{phraseRepos(l.compte, l.o.date, aujourdHui)}</p>
          </div>
          {l.compte && (
            <div className="shrink-0">
              <TuEtaisLa />
            </div>
          )}
        </li>
      );
    case "retiree":
      return (
        <li className={`${carte} border-gold/20 bg-night-deep/40`}>
          <div className="min-w-0">
            <p className="font-serif text-lg text-ink">Activité retirée du programme</p>
            <p className="mt-1 text-sm text-mist">
              Elle a eu lieu, et tu y étais : ta présence compte toujours, même si elle n&apos;apparaît plus à
              l&apos;emploi du temps.
            </p>
          </div>
          <div className="shrink-0">
            <TuEtaisLa />
          </div>
        </li>
      );
  }
}

export function ActivitesSemaine({
  semaine,
  lundi,
  maintenant,
}: {
  semaine: SemaineDuMembre;
  lundi: string;
  maintenant: InstantIci;
}) {
  // L'état vide se décide sur les ACTIVITÉS : une semaine de Repos ou de séances
  // annulées n'a rien à choisir, même si elle a des lignes à montrer.
  const vide =
    semaine.activites === 0 ? (
      <p className="rounded-xl border border-dashed border-gold/25 p-8 text-center text-sm text-mist">
        Aucune activité au programme cette semaine : rien à choisir.{" "}
        <Link
          href={`/emploi-du-temps?semaine=${lundi}`}
          className="text-gold-light underline underline-offset-2 hover:text-gold-bright"
        >
          Voir l&apos;emploi du temps
        </Link>
      </p>
    ) : null;

  if (semaine.jours.length === 0) return vide;

  return (
    <>
      {vide}
      <ol className={`space-y-6 ${vide ? "mt-6" : ""}`}>
        {semaine.jours.map((j) => (
          <li key={j.date}>
            <h3 className="qp-overline">
              {libelleJour(j.date)}
              {j.date === maintenant.date && (
                <span className="normal-case tracking-normal text-mist">{" · aujourd'hui"}</span>
              )}
            </h3>
            <ul className="mt-3 space-y-2">
              {j.lignes.map((l) => (
                // La clé de l'occurrence : `BoutonPresence` doit rester LE MÊME composant
                // quand la page se redessine, sinon son message part avec lui.
                <Ligne key={l.genre === "retiree" ? `retiree-${l.cle}` : l.o.key} l={l} lundi={lundi} aujourdHui={maintenant.date} />
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </>
  );
}
