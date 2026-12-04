import Link from "next/link";
import { category, DAY_LABELS } from "@/lib/schedule/categories";
import { intervalleEffectif, type SlotInput } from "@/lib/schedule/core";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { basculerCreneau } from "@/app/admin/(panel)/emploi-du-temps/actions";

/**
 * Le programme qui revient chaque semaine, sous la grille.
 *
 * LES SEPT JOURS SONT TOUJOURS AFFICHÉS, même vides. Une liste des seules
 * activités existantes ne permet pas de distinguer un jour délibérément libre
 * d'un jour qu'on a oublié de remplir : « Rien ce jour-là » est un état qu'on
 * lit, pas une absence de ligne qu'on interprète.
 *
 * Mettre au repos suspend sans supprimer. Les exceptions déjà posées et les
 * comptes rendus déjà écrits restent en base ; réactiver les fait revenir.
 */

function heure(hhmm: string): string {
  const [h, m] = hhmm.split(":");
  return m === "00" ? `${Number(h)}h` : `${Number(h)}h${m}`;
}

function Creneau({ c }: { c: SlotInput }) {
  const cat = category(c.category);

  return (
    <li
      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 ${
        c.isActive ? cat.card : "border-mist/25 bg-night-deep/50"
      }`}
    >
      <Link href={`/admin/emploi-du-temps/${c.id}`} className="min-w-0 flex-1">
        <span className="block text-[11px] uppercase tracking-wider text-gold-light">
          {heure(c.startTime)}
          {c.endTime ? ` – ${heure(c.endTime)}` : ""}
          {intervalleEffectif(c) > 1 && ` · 1 sem. sur ${intervalleEffectif(c)}`}
          {c.endsOn && ` · jusqu'au ${c.endsOn.slice(8)}/${c.endsOn.slice(5, 7)}`}
        </span>
        <span
          className={`qp-title block truncate text-base ${
            c.isActive ? "text-ink" : "text-mist line-through"
          }`}
        >
          {c.title}
        </span>
      </Link>

      <form action={basculerCreneau} className="shrink-0">
        <input type="hidden" name="slotId" value={c.id} />
        <input type="hidden" name="actif" value={c.isActive ? "non" : "oui"} />
        <BoutonEnvoi
          className={`rounded-full border px-3 py-1 text-[11px] transition ${
            c.isActive
              ? "border-gold/40 text-mist hover:border-gold hover:text-ink"
              : "border-gold-bright/50 text-gold-bright hover:bg-gold/10"
          }`}
          enCours="…"
        >
          {c.isActive ? "Mettre au repos" : "Remettre au programme"}
        </BoutonEnvoi>
      </form>
    </li>
  );
}

export function ProgrammeRecurrent({ creneaux }: { creneaux: SlotInput[] }) {
  // Sept entrées, toujours, du lundi au dimanche.
  const parJour = Array.from({ length: 7 }, (_, i) =>
    creneaux
      .filter((c) => c.dayOfWeek === i + 1)
      .sort((a, b) => a.startTime.localeCompare(b.startTime)),
  );

  return (
    <section className="mt-12 border-t border-gold/25 pt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="qp-title text-2xl text-ink">Programme récurrent</h2>
          <p className="mt-1 max-w-2xl text-sm text-mist">
            Ce qui revient chaque semaine, et qui remplit la grille ci-dessus. Modifier un créneau
            ici change <strong className="text-ink">toutes</strong>{" "}
            les semaines — pour une seule,
            passez par la grille. Un jour peut n&apos;avoir rien de prévu : mettez son créneau au
            repos, il reviendra intact quand vous le voudrez.
          </p>
        </div>
        <Link href="/admin/emploi-du-temps/new" className="qp-btn qp-btn--solid !px-5 !py-2">
          Nouveau créneau
        </Link>
      </div>

      <ul className="mt-6 space-y-4">
        {parJour.map((duJour, i) => {
          const actifs = duJour.filter((c) => c.isActive);
          return (
            <li key={i}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-gold/20 pb-1">
                <h3 className="qp-overline">{DAY_LABELS[i]}</h3>
                {actifs.length === 0 && (
                  <span className="text-[11px] uppercase tracking-wider text-mist">
                    Rien ce jour-là
                  </span>
                )}
              </div>

              {duJour.length === 0 ? (
                <p className="mt-2 rounded-lg border border-dashed border-gold/20 px-3 py-3 text-sm text-mist">
                  Aucun créneau.{" "}
                  <Link
                    href="/admin/emploi-du-temps/new"
                    className="text-gold-light underline underline-offset-2"
                  >
                    En ajouter un
                  </Link>
                  .
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {duJour.map((c) => (
                    <Creneau key={c.id} c={c} />
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
