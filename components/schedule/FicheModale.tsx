import Image from "next/image";
import type { Occurrence } from "@/lib/schedule/core";
import type { Fiche } from "@/lib/schedule/reports";
import { plage } from "@/lib/schedule/layout";
import { category } from "@/lib/schedule/categories";

/**
 * Le détail d'une séance, en modale — sans une ligne de JavaScript.
 *
 * Son contenu est la DESCRIPTION de la séance, plus ses photos s'il y en a. Pas
 * de texte propre : deux endroits pour écrire la même chose finissent toujours
 * par se contredire.
 *
 * Le mécanisme est l'ancre : le lien de la carte pointe sur `#fiche-<clé>`, et
 * la règle `:target` du CSS rend la boîte visible. Ouverture instantanée, aucun
 * aller-retour serveur, et un lien vers une séance précise se partage tel quel.
 *
 * `FERMETURE` ne désigne AUCUN élément de la page, et c'est tout l'intérêt :
 * quand un fragment ne se résout pas, le navigateur laisse le défilement
 * exactement où il était. Aucune autre valeur ne convient — `#` et `#top`
 * remontent en haut, et toute ancre réelle amène sa cible à l'écran, ce qui
 * déplaçait la page à la fermeture. Une modale doit rendre la vue intacte : sans
 * JavaScript, c'est la seule façon de le faire.
 *
 * Corollaire : ne jamais donner cet identifiant à un élément. La modale
 * resterait ouverte, ou la page se remettrait à sauter.
 *
 * Ce qu'on ne peut pas faire sans JavaScript, et qu'il faut assumer : la touche
 * Échap ne ferme pas, et le focus n'est pas enfermé dans la boîte. D'où
 * l'absence d'`aria-modal` : annoncer un confinement qui n'existe pas
 * tromperait un lecteur d'écran. Le lien de fermeture est explicite, et le
 * défilement de l'arrière-plan est verrouillé en CSS.
 */

/** Fragment de fermeture. Volontairement sans élément correspondant. */
const FERMETURE = "#ferme";

const MOIS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

function jourLisible(iso: string): string {
  const [a, m, j] = iso.split("-").map(Number);
  return `${j} ${MOIS[m - 1]} ${a}`;
}

/** Vrai s'il y a quelque chose à montrer : une description, ou des photos. */
export function aDuDetail(o: Occurrence, fiche?: Fiche): boolean {
  return Boolean(o.description?.trim()) || (fiche?.photos.length ?? 0) > 0;
}

export function FicheModale({ o, fiche }: { o: Occurrence; fiche?: Fiche }) {
  const cat = category(o.category);
  const photos = fiche?.photos ?? [];

  return (
    <div id={`fiche-${o.key}`} className="qp-fiche" role="dialog" aria-label={`Séance — ${o.title}`}>
      {/* Le fond est un lien : cliquer à côté referme, comme on s'y attend. */}
      <a href={FERMETURE} className="qp-fiche__fond" aria-label="Fermer" />

      <article className="qp-fiche__boite">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-gold/25 pb-4">
          <div className="min-w-0">
            <p className="qp-overline">{jourLisible(o.date)}</p>
            <h2 className="qp-title mt-1 text-2xl text-ink">{o.title}</h2>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs uppercase tracking-wider text-mist">
              <span className={`h-2 w-2 rounded-full ${cat.dot}`} aria-hidden />
              {cat.label}
              <span className="text-gold-light">{plage(o)}</span>
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {/* Une accroche suffit à rendre l'événement « ouvrable », et la
                carte cesse alors de mener à sa page : sans ce lien, l'image de
                couverture et le corps de l'article devenaient injoignables
                depuis l'emploi du temps. On garde l'ordre des branches de la
                carte — la modale reste le seul accès aux photos — et on donne
                une issue à la modale. */}
            {o.eventSlug && (
              <a href={`/evenements/${o.eventSlug}`} className="qp-btn !px-4 !py-1.5 !text-xs">
                Voir l&apos;événement
              </a>
            )}
            <a href={FERMETURE} className="qp-btn !px-4 !py-1.5 !text-xs">
              Fermer
            </a>
          </div>
        </header>

        {o.cancelled && (
          <p className="mt-4 text-sm uppercase tracking-wider text-danger">
            Séance annulée{o.reason ? ` — ${o.reason}` : ""}
          </p>
        )}

        {o.description && (
          <div className="mt-5 space-y-3 text-sm leading-relaxed text-mist">
            {o.description.split(/\n{2,}/).map((paragraphe, i) => (
              <p key={i}>{paragraphe}</p>
            ))}
          </div>
        )}

        {photos.length > 0 && (
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {photos.map((photo) => (
              <li key={photo.id}>
                <figure className="overflow-hidden rounded-lg border border-gold/25">
                  <div className="relative aspect-video">
                    <Image
                      src={photo.url}
                      alt={photo.caption ?? `Photo de la séance du ${jourLisible(o.date)}`}
                      fill
                      loading="lazy"
                      className="object-cover"
                      sizes="(max-width: 640px) 100vw, 40vw"
                    />
                  </div>
                  {photo.caption && (
                    <figcaption className="px-3 py-2 text-xs text-mist">{photo.caption}</figcaption>
                  )}
                </figure>
              </li>
            ))}
          </ul>
        )}
      </article>
    </div>
  );
}
