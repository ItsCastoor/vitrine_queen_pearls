import Image from "next/image";
import type { Occurrence } from "@/lib/schedule/core";
import type { Fiche } from "@/lib/schedule/reports";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import {
  ajouterPhotosAction,
  basculerPhotosAction,
  supprimerFicheAction,
  supprimerPhotoAction,
} from "@/app/admin/(panel)/emploi-du-temps/fiche-actions";

/**
 * Les photos d'une séance.
 *
 * Il n'y a PAS de texte à saisir ici, et c'est délibéré : le texte d'une séance
 * est sa description. Deux endroits pour écrire la même chose finissent
 * toujours par se contredire.
 *
 * Le piège que cet écran doit désamorcer : la description appartient au créneau
 * récurrent, donc l'écrire là la change pour toutes les semaines. Pour raconter
 * un jour précis, il faut passer par « Modifier cette séance, cette semaine
 * seulement ». On le dit, plutôt que de laisser le découvrir.
 */

const etiquette = "mb-1 block text-[11px] uppercase tracking-wider text-mist";

export function CompteRendu({
  o,
  semaine,
  fiche,
  photosRefusees,
}: {
  o: Occurrence;
  semaine: string;
  fiche: Fiche | null;
  photosRefusees?: number;
}) {
  const nb = fiche?.photos.length ?? 0;

  return (
    // Fermé d'office, comme les autres options du panneau ; ouvert seulement pour montrer
    // les photos refusées d'un envoi — le message est à l'intérieur.
    <details className="mt-5 rounded-lg border border-gold/20 p-4" open={Boolean(photosRefusees)}>
      <summary className="cursor-pointer text-sm text-gold-light">
        Photos de la séance
        {nb > 0 && (
          <span className="ml-2 text-[11px] uppercase tracking-wider text-gold-bright">
            {nb} photo{nb > 1 ? "s" : ""}
            {fiche && !fiche.isPublished && " · masquées"}
          </span>
        )}
      </summary>

      <p className="mt-4 text-[11px] text-mist">
        Les visiteurs ouvrent la séance depuis l&apos;emploi du temps et y lisent sa{" "}
        <strong className="text-ink">description</strong>, accompagnée de ces photos. Pour raconter
        ce qu&apos;on a fait un jour précis, écrivez dans « Modifier cette séance, cette semaine
        seulement » plus haut : la description du créneau, elle, vaut pour toutes les semaines.
      </p>

      {o.description ? (
        <blockquote className="mt-3 border-l-2 border-gold/40 pl-3 text-sm italic leading-relaxed text-mist">
          {o.description}
        </blockquote>
      ) : (
        <p className="mt-3 text-[11px] italic text-mist/70">
          Cette séance n&apos;a pas encore de description : la modale n&apos;affichera que les
          photos.
        </p>
      )}

      <form action={ajouterPhotosAction} className="mt-5 grid gap-3 border-t border-gold/20 pt-5">
        <input type="hidden" name="occurrenceKey" value={o.key} />
        <input type="hidden" name="date" value={o.date} />
        <input type="hidden" name="semaine" value={semaine} />
        <input type="hidden" name="slotId" value={o.slotId ?? ""} />
        {/* Seul un ajout ponctuel a un overrideId stable : sur un créneau
            récurrent, ce champ désigne l'exception, recréée à chaque geste. */}
        {o.kind === "extra" && <input type="hidden" name="overrideId" value={o.overrideId ?? ""} />}

        <label>
          <span className={etiquette}>Ajouter des photos</span>
          <input
            type="file"
            name="images"
            multiple
            accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
            className="w-full text-sm text-mist file:mr-3 file:rounded-full file:border file:border-gold/40 file:bg-night-deep/60 file:px-4 file:py-1.5 file:text-xs file:text-gold-light"
          />
          <span className="mt-1 block text-[11px] text-mist">
            Elles s&apos;ajoutent à celles déjà présentes. Comptez trois photos de téléphone par
            envoi : au-delà de 10 Mo au total, la requête est refusée avant d&apos;arriver.
          </span>
        </label>

        {photosRefusees ? (
          <p className="text-[11px] text-danger">
            {photosRefusees} photo{photosRefusees > 1 ? "s ont" : " a"} été refusée
            {photosRefusees > 1 ? "s" : ""} — format non accepté, ou fichier de plus de 10 Mo. Les
            autres sont bien enregistrées.
          </p>
        ) : null}

        <BoutonEnvoi className="qp-btn qp-btn--solid !px-5 !py-2 justify-self-start" enCours="Téléversement…">
          Ajouter ces photos
        </BoutonEnvoi>
      </form>

      {fiche && nb > 0 && (
        <div className="mt-5 border-t border-gold/20 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={etiquette}>
              Photos ({nb}){!fiche.isPublished && " — masquées aux visiteurs"}
            </p>
            <form action={basculerPhotosAction}>
              <input type="hidden" name="reportId" value={fiche.id} />
              <input type="hidden" name="publier" value={fiche.isPublished ? "non" : "oui"} />
              <BoutonEnvoi
                className={`rounded-full border px-3 py-1 text-[11px] transition ${
                  fiche.isPublished
                    ? "border-gold/40 text-mist hover:border-gold hover:text-ink"
                    : "border-gold-bright/50 text-gold-bright hover:bg-gold/10"
                }`}
                enCours="…"
              >
                {fiche.isPublished ? "Masquer aux visiteurs" : "Rendre visible"}
              </BoutonEnvoi>
            </form>
          </div>

          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {fiche.photos.map((photo) => (
              <li key={photo.id} className="space-y-2">
                <div className="relative aspect-video overflow-hidden rounded-lg border border-gold/25">
                  <Image src={photo.url} alt={photo.caption ?? ""} fill className="object-cover" />
                </div>
                <form action={supprimerPhotoAction}>
                  <input type="hidden" name="photoId" value={photo.id} />
                  <input type="hidden" name="reportId" value={fiche.id} />
                  <BoutonEnvoi
                    className="w-full rounded-full border border-danger/40 px-2 py-1 text-[11px] text-danger transition hover:bg-danger/10"
                    enCours="…"
                  >
                    Retirer
                  </BoutonEnvoi>
                </form>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-mist">
            « Retirer » décroche la photo de la séance. Le fichier reste sur le serveur, comme pour
            toutes les images du site.
          </p>

          <details className="mt-4">
            <summary className="cursor-pointer text-xs text-danger">
              Retirer toutes les photos
            </summary>
            <form action={supprimerFicheAction} className="mt-3">
              <input type="hidden" name="reportId" value={fiche.id} />
              <p className="mb-3 max-w-md text-[11px] text-mist">
                Les {nb} photo{nb > 1 ? "s" : ""} seront décrochées de cette séance. La description,
                elle, ne bouge pas.
              </p>
              <BoutonEnvoi
                className="rounded-full border border-danger/50 px-4 py-2 text-xs text-danger transition hover:bg-danger/10"
                enCours="Suppression…"
              >
                Retirer définitivement
              </BoutonEnvoi>
            </form>
          </details>
        </div>
      )}
    </details>
  );
}
