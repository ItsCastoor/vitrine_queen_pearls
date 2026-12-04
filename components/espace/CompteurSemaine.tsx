import type { EtatCompteur } from "@/lib/presences/compteur";

/**
 * Le compteur de la semaine : « 1 / 2 », et son état en MOTS (`etatCompteur`).
 *
 * Un compteur, pas une relance — choix du club : rien n'est bloqué, rien n'est
 * réclamé. La couleur souligne l'obligation remplie, mais ne la dit jamais seule :
 * la phrase et la coche la disent aussi.
 *
 * Une semaine NON exigée (avant l'arrivée, semaine d'arrivée, excusée, moins de 2
 * activités au programme : le verdict de l'admin) reste neutre, REMPLIE OU NON : ni
 * accent, ni coche ✓, pastilles estompées, et la phrase dit pourquoi rien n'est
 * demandé. Une recrue arrivée le lundi avec 2 présences voyait « ✓ Obligation
 * remplie » en accent, au-dessus d'une barre creuse « arrivée » dans les graphiques
 * (constaté en revue) : le compteur ne dit pas l'inverse du graphique.
 */
export function CompteurSemaine({ etat, courante }: { etat: EtatCompteur; courante: boolean }) {
  const { compte, requis, atteint, exigee, phrase } = etat;
  const neutre = !exigee;
  // Le minimum n'est « rempli » que s'il est exigé : sinon, ni accent ni coche.
  const rempli = exigee && atteint;
  // Une pastille par activité demandée, plus celles choisies au-delà.
  const pastilles = Math.max(requis, compte);

  return (
    <div
      className={`flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl border p-5 ${
        rempli ? "border-gold/60 bg-gold/10" : neutre ? "border-mist/25 bg-night-deep/30" : "border-gold/25 bg-night-deep/40"
      }`}
    >
      <p className="flex items-baseline gap-2">
        <span aria-hidden className={`text-5xl font-semibold leading-none ${neutre ? "text-mist" : "text-ink"}`}>
          {compte}
        </span>
        <span aria-hidden className="text-2xl text-mist">
          / {requis}
        </span>
        <span className="sr-only">{`${compte} activité${compte > 1 ? "s" : ""} sur ${requis}`}</span>
        <span className="text-sm text-mist">{courante ? " cette semaine" : " sur la semaine"}</span>
      </p>
      <div className="min-w-0 flex-1">
        <p aria-hidden className="flex gap-1.5">
          {Array.from({ length: pastilles }, (_, i) => (
            <span
              key={i}
              className={`inline-block h-2.5 w-2.5 rounded-full ${
                i < compte
                  ? neutre
                    ? "bg-mist/60"
                    : "bg-gold"
                  : neutre
                    ? "border border-dashed border-mist/40"
                    : "border border-mist/50"
              }`}
            />
          ))}
        </p>
        <p className={`mt-2 text-base ${rempli ? "text-gold-light" : neutre ? "text-mist" : "text-ink"}`}>
          {rempli && <span aria-hidden>✓ </span>}
          {phrase}
        </p>
      </div>
    </div>
  );
}
