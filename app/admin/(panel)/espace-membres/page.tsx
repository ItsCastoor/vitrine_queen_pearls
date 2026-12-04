import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, isNotNull } from "drizzle-orm";
import { requirePermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db/client";
import { staff } from "@/lib/db/schema";
import { INFOS_PRIVEES } from "@/lib/membre/infos";
import { infosPriveesDeTous, propositionsAModerer } from "@/lib/membre/queries";
import { MOTIF_REFUS_MAX } from "@/lib/membre/regles";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { OngletsSororite } from "@/components/admin/OngletsSororite";
import { messageDe } from "@/lib/messages";
import { accepter, refuser, supprimerInfos, supprimerProposition } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Équipe & membres · Espace membres" };

/**
 * L'espace membre vu de l'admin, en deux onglets de « Équipe & membres » (voir
 * `OngletsSororite`) : les descriptions à valider (par défaut), et les infos
 * privées que les membres ont remplies (`?vue=infos`, en lecture seule — elles
 * sont à eux).
 *
 * Les LECTURES lèvent : l'écran sert à publier, et un repli vide présenterait
 * « aucune proposition » pendant qu'une membre attend sa validation.
 */

const MESSAGES: Record<string, { ton: "ok" | "erreur"; texte: string }> = {
  acceptee: { ton: "ok", texte: "Description publiée sur le profil et la carte du membre." },
  refusee: { ton: "ok", texte: "Proposition refusée. Le membre voit le motif dans son espace." },
  supprimee: { ton: "ok", texte: "Proposition supprimée." },
  "infos-supprimees": { ton: "ok", texte: "Infos supprimées." },
  perimee: {
    ton: "erreur",
    texte:
      "Cela a changé entre-temps (le membre a remplacé ou retiré sa proposition, elle a déjà été traitée, ou la liaison de la fiche a changé). Relisez l'état affiché ci-dessous. Rien n'a été enregistré.",
  },
  auteur: {
    ton: "erreur",
    texte:
      "Cette proposition a été écrite par un compte Discord qui n'est plus celui de la fiche : elle ne peut être ni publiée ni refusée en son nom (personne ne lirait le refus). Rien n'a été enregistré.",
  },
};

/**
 * L'avertissement d'un texte écrit par un compte qui n'est plus celui de la fiche.
 * Une fiche DÉLIÉE n'est pas une erreur de liaison : le texte est sans doute bien
 * de sa titulaire, et le dire autrement pousserait à le supprimer à tort.
 */
function AncienCompte({ auteur, quoi, ficheSansCompte }: { auteur: string; quoi: string; ficheSansCompte: boolean }) {
  return (
    <p className="mt-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs leading-relaxed text-danger">
      {ficheSansCompte ? (
        <>
            {quoi} par le compte Discord <code className="font-mono">{auteur}</code>, alors relié à cette fiche ; la fiche
            n&apos;est reliée à aucun compte aujourd&apos;hui. Reliez-la de nouveau à ce compte pour pouvoir y répondre.
        </>
      ) : (
        <>
            {quoi} par un autre compte Discord (<code className="font-mono">{auteur}</code>) que celui relié aujourd&apos;hui
            à cette fiche — la liaison a été corrigée depuis. Ce n&apos;est pas la titulaire actuelle qui l&apos;a écrit.
        </>
      )}
    </p>
  );
}

const date = (d: Date) =>
  d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

export default async function EspaceMembresAdmin({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erreur?: string; vue?: string }>;
}) {
  await requirePermission("staff");
  const { ok, erreur, vue: vueBrute } = await searchParams;
  const vue = vueBrute === "infos" ? "infos" : "descriptions";
  const message = messageDe(MESSAGES, erreur) ?? messageDe(MESSAGES, ok);

  const [propositions, infos, actives] = await Promise.all([
    propositionsAModerer(),
    vue === "infos" ? infosPriveesDeTous() : Promise.resolve([]),
    db
      .select({ id: staff.id })
      .from(staff)
      .where(and(eq(staff.isActive, true), isNotNull(staff.discordUserId))),
  ]);
  const enAttente = propositions.filter((p) => p.statut === "pending").length;

  return (
    <div>
      <p className="qp-overline mb-1">Gestion</p>
      <h1 className="qp-title text-4xl text-ink">Équipe & membres</h1>
      <OngletsSororite actif={vue} enAttente={enAttente} />

      <p className="mt-4 max-w-3xl text-sm text-mist">
        Les membres se connectent sur le site avec leur compte Discord, depuis le lien « Espace membre ». Seul un
        compte relié à une fiche <strong className="font-medium text-ink">active</strong> peut entrer
        {` — ${actives.length} fiche${actives.length > 1 ? "s le sont" : " l'est"} aujourd'hui. `}
        Pour couper l&apos;accès de quelqu&apos;un, déliez son compte ou désactivez sa fiche : c&apos;est immédiat.
      </p>

      {message && (
        <p
          role={message.ton === "erreur" ? "alert" : "status"}
          className={`mt-6 rounded-lg border px-4 py-3 text-sm ${
            message.ton === "erreur" ? "border-danger/40 bg-danger/10 text-danger" : "border-gold/40 bg-gold/10 text-gold-light"
          }`}
        >
          {message.texte}
        </p>
      )}

      {vue === "descriptions" && (propositions.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-gold/25 p-8 text-center text-sm text-mist">
          Aucune description en attente.
        </p>
      ) : (
        <ul className="mt-6 space-y-6">
          {propositions.map((p) => (
            <li key={p.id} className="rounded-xl border border-gold/25 bg-night-deep/40 p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-ink">
                  <Link href={`/equipe/${p.ficheId}`} target="_blank" className="font-medium underline underline-offset-2 hover:text-gold-light">
                    {p.nom}
                  </Link>{" "}
                  <span className="text-mist">— {p.grade}</span>
                </p>
                <p className="text-xs text-mist">
                  Proposée le {date(p.proposeeLe)}
                  {p.statut === "rejected" && " · déjà refusée"}
                </p>
              </div>
              {!p.auteurActuel && <AncienCompte auteur={p.auteur} quoi="Écrite" ficheSansCompte={p.ficheSansCompte} />}

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div>
                  <p className="qp-overline mb-2">Publiée aujourd&apos;hui</p>
                  <p className="whitespace-pre-line rounded-lg border border-gold/15 p-3 text-sm leading-relaxed text-mist">
                    {p.publiee || <em>Aucune description.</em>}
                  </p>
                </div>
                <div>
                  <p className="qp-overline mb-2">Proposée</p>
                  <p className="whitespace-pre-line rounded-lg border border-gold/40 bg-gold/5 p-3 text-sm leading-relaxed text-ink">
                    {p.texte || <em>Retirer la description.</em>}
                  </p>
                </div>
              </div>

              {!p.auteurActuel ? (
                <form action={supprimerProposition} className="mt-4">
                  <input type="hidden" name="id" value={p.id} />
                  <BoutonEnvoi className="rounded-full border border-danger/60 px-5 py-2 text-xs uppercase tracking-wider text-danger hover:bg-danger/10">
                    Supprimer cette proposition
                  </BoutonEnvoi>
                </form>
              ) : (
                <div className="mt-4 flex flex-wrap items-start gap-4">
                  <form action={accepter}>
                    <input type="hidden" name="id" value={p.id} />
                    <BoutonEnvoi className="rounded-full border border-gold bg-gold px-5 py-2 text-xs uppercase tracking-wider text-ink hover:bg-gold-bright">
                      {p.texte ? "Publier" : "Retirer la description"}
                    </BoutonEnvoi>
                  </form>
                  <details className="min-w-0 flex-1">
                    <summary className="cursor-pointer text-sm text-mist hover:text-ink">Refuser…</summary>
                    <form action={refuser} className="mt-3 space-y-3">
                      <input type="hidden" name="id" value={p.id} />
                      <label className="block text-sm text-mist">
                        Motif, montré au membre (facultatif)
                        <input
                          name="motif"
                          maxLength={MOTIF_REFUS_MAX}
                          className="qp-field mt-1 px-3 py-2 text-sm"
                        />
                      </label>
                      <BoutonEnvoi className="rounded-full border border-danger/60 px-5 py-2 text-xs uppercase tracking-wider text-danger hover:bg-danger/10">
                        Refuser
                      </BoutonEnvoi>
                    </form>
                  </details>
                </div>
              )}
            </li>
          ))}
        </ul>
      ))}

      {vue === "infos" && (
        <>
          <p className="mt-3 max-w-3xl text-sm text-mist">
            Remplies par chaque membre depuis son espace, visibles du membre concerné et de l&apos;administration. Elles
            disparaissent avec la fiche.
          </p>
          {infos.length === 0 ? (
            <p className="mt-6 rounded-xl border border-dashed border-gold/25 p-8 text-center text-sm text-mist">
              Aucun membre n&apos;a encore rempli ses infos.
            </p>
          ) : (
            <div className="mt-6 overflow-x-auto">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-gold/25 text-xs uppercase tracking-wider text-mist">
                    <th scope="col" className="py-2 pr-4 font-normal">Membre</th>
                    {INFOS_PRIVEES.map((c) => (
                      <th key={c.cle} scope="col" className="py-2 pr-4 font-normal">
                        {c.libelle}
                      </th>
                    ))}
                    <th scope="col" className="py-2 font-normal">Modifiées le</th>
                  </tr>
                </thead>
                <tbody>
                  {infos.map((f) => (
                    <tr key={`${f.ficheId}-${f.auteur}`} className="border-b border-gold/10 align-top">
                      <th scope="row" className="py-3 pr-4 font-normal text-ink">
                        {f.nom}
                        {!f.auteurActuel && (
                          <>
                            <AncienCompte auteur={f.auteur} quoi="Écrites" ficheSansCompte={f.ficheSansCompte} />
                            <form action={supprimerInfos} className="mt-2">
                              <input type="hidden" name="fiche" value={f.ficheId} />
                              <input type="hidden" name="auteur" value={f.auteur} />
                              <BoutonEnvoi className="text-xs text-danger underline underline-offset-2 hover:text-ink">
                                Supprimer ces infos
                              </BoutonEnvoi>
                            </form>
                          </>
                        )}
                      </th>
                      {INFOS_PRIVEES.map((c) => (
                        <td key={c.cle} className="whitespace-pre-line py-3 pr-4 text-mist">
                          {f.infos.get(c.cle) ?? "—"}
                        </td>
                      ))}
                      <td className="whitespace-nowrap py-3 text-xs text-mist">{date(f.modifieesLe)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
