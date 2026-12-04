import type { CompteConnu, Fiche } from "@/lib/membre/fiches";
import type { Suggestion } from "@/lib/membre/rapprochement";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { CocherSuggestions } from "@/components/admin/CocherSuggestions";
import { AccordLiaison } from "@/components/admin/AccordLiaison";

/**
 * L'écran de liaison des fiches (onglet « Comptes Discord » de « Équipe & membres »),
 * sans la garde, ni les lectures, ni l'en-tête : la page s'en charge. Séparé pour
 * pouvoir l'afficher avec de vraies données sans session.
 */

function libelleCompte(c: CompteConnu): string {
  const morceaux = [c.pseudo];
  if (c.username && c.username !== c.pseudo) morceaux.push(`@${c.username}`);
  if (c.aAnnonce) morceaux.push("a déjà annoncé des présences");
  if (c.surLeServeur === false) morceaux.push("a quitté le serveur");
  return morceaux.join(" · ");
}

function Etat({ lie, suggestion }: { lie: boolean; suggestion: Suggestion | undefined }) {
  if (lie) return <span className="text-[11px] uppercase tracking-wider text-emerald-700">Liée</span>;
  if (suggestion?.confiance === "identique") {
    return <span className="text-[11px] uppercase tracking-wider text-gold-light">Suggestion · nom identique</span>;
  }
  if (suggestion) {
    return (
      <span className="text-[11px] uppercase tracking-wider text-gold-bright">Suggestion · nom proche, à vérifier</span>
    );
  }
  return <span className="text-[11px] uppercase tracking-wider text-mist">Aucune correspondance trouvée</span>;
}

export function LiaisonFiches({
  liste,
  comptes,
  suggestions,
  avertissement,
  refus,
  nbEnregistres,
  action,
}: {
  liste: Fiche[];
  comptes: CompteConnu[];
  suggestions: Map<number, Suggestion>;
  avertissement: string | null;
  refus: string | null;
  nbEnregistres: number | null;
  action: (formData: FormData) => Promise<void>;
}) {
  const parId = new Map(comptes.map((c) => [c.id, c]));
  const liees = liste.filter((f) => f.discordUserId).length;
  const comptesLies = new Set(liste.map((f) => f.discordUserId).filter(Boolean));
  const suggeres = new Set([...suggestions.values()].map((s) => s.compteId));
  const nbSuggestions = liste.filter((f) => !f.discordUserId && suggestions.has(f.id)).length;
  const sansFiche = comptes.filter((c) => c.aAnnonce && !comptesLies.has(c.id) && !suggeres.has(c.id));

  return (
    <div>
      <p className="mt-4 max-w-3xl text-sm text-mist">
        Relier une fiche à son compte Discord rattache à son nom toutes les présences que ce compte annonce, passées
        et à venir (tableau des présences, rappels des cours), et, si la fiche est active, lui ouvre l&apos;espace
        membre du site. Le lien suit
        le compte, pas le pseudo : il tient quand elle change de surnom. Cochez les suggestions justes, ou choisissez
        un autre compte dans la liste :{" "}
        <strong className="text-ink">rien n&apos;est enregistré</strong> avant le bouton du bas.
      </p>
      <p className="mt-3 text-xs uppercase tracking-wider text-gold-light">
        {liees} fiche{liees > 1 ? "s" : ""} liée{liees > 1 ? "s" : ""} sur {liste.length}
      </p>

      {refus && (
        <p role="alert" className="mt-6 rounded-lg border border-danger/50 bg-danger/10 p-4 text-sm text-danger">
          {refus}
        </p>
      )}
      {!refus && nbEnregistres !== null && (
        <p role="status" className="mt-6 rounded-lg border border-gold/40 bg-gold/10 p-4 text-sm text-gold-light">
          {nbEnregistres === 0
            ? "Aucun changement : les liens étaient déjà ceux-là."
            : nbEnregistres === 1
              ? "1 lien enregistré."
              : `${nbEnregistres} liens enregistrés.`}
        </p>
      )}
      {avertissement && (
        <p className="mt-6 rounded-lg border border-gold-bright/40 bg-haze/20 p-4 text-sm text-mist">
          {`${avertissement} En attendant, seuls les comptes qui ont déjà annoncé une présence sont proposés.`}
        </p>
      )}

      {liste.length === 0 ? (
        <p className="mt-8 rounded-xl border border-dashed border-gold/25 p-8 text-center text-sm text-mist">
          Aucune fiche dans « Équipe & membres » pour l&apos;instant.
        </p>
      ) : (
        <form action={action} className="mt-8">
          <ul className="qp-card divide-y divide-gold/10">
            {liste.map((f) => {
              const suggestion = f.discordUserId ? undefined : suggestions.get(f.id);
              // La liste montre la BASE, jamais la suggestion : présélectionnée,
              // une suggestion refusée revenait choisie à chaque affichage et se
              // réécrivait au premier « Enregistrer » donné pour une autre ligne.
              // Accepter une suggestion est un geste : la case ci-dessous.
              const enBase = f.discordUserId ?? "";
              const compteLie = f.discordUserId ? parId.get(f.discordUserId) : undefined;
              const suggere = suggestion ? parId.get(suggestion.compteId) : undefined;
              return (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="qp-title text-lg text-ink">
                      {f.nom}
                      {!f.active && <span className="ml-2 text-xs text-mist">(fiche masquée)</span>}
                    </p>
                    <p className="text-xs text-mist">{f.role}</p>
                    <Etat lie={!!f.discordUserId} suggestion={suggestion} />
                  </div>
                  <div className="flex min-w-0 flex-col gap-2 sm:w-96">
                  {/* L'état affiché repart avec le formulaire : un lien changé entre-temps ailleurs fait tout refuser. */}
                  <input type="hidden" name={`avant-${f.id}`} value={enBase} />
                  {suggestion && suggere && (
                    <label className="flex items-start gap-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        name={`accepter-${f.id}`}
                        value={suggestion.compteId}
                        data-suggestion
                        className="mt-1 accent-gold"
                      />
                      <span>
                        {/* Le libellé complet : @identifiant, présences, départ du serveur — de quoi vérifier. */}
                        Lier à « {libelleCompte(suggere)} »
                        <span className="sr-only"> pour la fiche {f.nom}</span>
                        {suggestion.confiance === "proche" && (
                          <span className="block text-xs text-gold-bright">nom proche : vérifiez que c&apos;est bien elle</span>
                        )}
                      </span>
                    </label>
                  )}
                  <label className="flex min-w-0 flex-col gap-1">
                    {suggestion ? (
                      <span className="text-xs text-mist">
                        ou un autre compte<span className="sr-only"> pour {f.nom}</span> (il l&apos;emporte sur la case) :
                      </span>
                    ) : (
                      <span className="sr-only">Compte Discord de {f.nom}</span>
                    )}
                    <select
                      name={`discord-${f.id}`}
                      defaultValue={enBase}
                      className="qp-field w-full"
                    >
                      <option value="">— Aucun compte lié —</option>
                      {/* Un compte lié mais disparu des deux sources reste choisi. */}
                      {f.discordUserId && !compteLie && (
                        <option value={f.discordUserId}>Compte {f.discordUserId} (introuvable)</option>
                      )}
                      {comptes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {libelleCompte(c)}
                        </option>
                      ))}
                    </select>
                  </label>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <BoutonEnvoi className="qp-btn qp-btn--solid" enCours="Enregistrement…">
              Enregistrer les liens
            </BoutonEnvoi>
            <CocherSuggestions nombre={nbSuggestions} />
            <p className="text-xs text-mist">Vérifiez en particulier les noms « proches ».</p>
          </div>
          <AccordLiaison />
        </form>
      )}

      {sansFiche.length > 0 && (
        <section className="mt-12">
          <h2 className="qp-overline border-b border-gold/25 pb-2">Présences annoncées sans fiche</h2>
          <p className="mt-2 text-sm text-mist">
            Ces comptes ont annoncé des présences mais ne correspondent à aucune fiche. Leurs présences restent
            visibles sous leur pseudo (vue d&apos;ensemble des présences), et ne comptent dans l&apos;obligation de
            personne tant qu&apos;ils ne sont pas reliés.
          </p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {sansFiche.map((c) => (
              <li key={c.id} className="rounded-full border border-gold/25 px-3 py-1 text-xs text-ink/80">
                {libelleCompte(c)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
