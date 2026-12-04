import type { Metadata } from "next";
import Link from "next/link";
import { infosPriveesDe, propositionDe } from "@/lib/membre/queries";
import { exigerMembre } from "@/lib/membre/session";
import { FormulaireDescription } from "@/components/espace/FormulaireDescription";
import { FormulaireInfos } from "@/components/espace/FormulaireInfos";
import { Bandeau } from "@/components/espace/Bandeau";
import { PanneauOnglets } from "@/components/espace/PanneauOnglets";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { messageDe } from "@/lib/messages";
import { effacerMonRefus, enregistrerMesInfos, proposerMaDescription, retirerMaProposition } from "../../actions";

export const metadata: Metadata = { title: "Mon profil", robots: { index: false, follow: false } };

/** Deux sous-onglets (`?vue=`) : la description publique (par défaut), les infos privées. */
type Vue = "description" | "infos";

const MESSAGES_OK: Record<string, string> = {
  proposee: "Description envoyée. Elle sera publiée sur ton profil dès que l'administration l'aura validée.",
  "proposition-retiree": "Proposition retirée. Ta description publiée ne change pas.",
  "refus-efface": "Refus effacé. Ta description publiée ne change pas.",
  infos: "Tes infos privées sont enregistrées.",
};

const MESSAGES_ERREUR: Record<string, string> = {
  "deja-traitee":
    "Il n'y avait plus cette proposition en attente : elle a déjà été retirée, remplacée, publiée ou refusée. Regarde ci-dessous où elle en est.",
};

const date = (d: Date) =>
  d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", year: "numeric" });

export default async function MonProfil({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erreur?: string; vue?: string }>;
}) {
  const m = await exigerMembre();
  const { ok, erreur, vue: vueBrute } = await searchParams;
  const vue: Vue = vueBrute === "infos" ? "infos" : "description";
  const succes = messageDe(MESSAGES_OK, ok);
  const refus = messageDe(MESSAGES_ERREUR, erreur);
  const [proposition, infos] = await Promise.all([
    propositionDe(m.ficheId, m.discordUserId),
    infosPriveesDe(m.ficheId, m.discordUserId),
  ]);

  return (
    <>
      {succes && <Bandeau>{succes}</Bandeau>}
      {refus && <Bandeau ton="erreur">{refus}</Bandeau>}

      <PanneauOnglets
        libelle="Mon profil"
        onglets={[
          { href: "/espace/profil", libelle: "Description publique", actif: vue === "description" },
          { href: "/espace/profil?vue=infos", libelle: "Infos privées", actif: vue === "infos" },
        ]}
      >
        {vue === "description" ? (
          <>
            <p className="max-w-2xl text-sm leading-relaxed text-mist">
              Visible de tous, sur{" "}
              <Link href={`/equipe/${m.ficheId}`} className="text-gold-light underline underline-offset-2 hover:text-gold-bright">
                ton profil public
              </Link>
              {m.estStaff ? "" : " et sur ta carte de la page « Équipe »"}. Chaque changement est relu par
              l&apos;administration avant d&apos;être publié.
            </p>

            <div className="mt-5 rounded-xl border border-gold/20 bg-night-deep/40 p-4">
              <p className="qp-overline">Publiée aujourd&apos;hui</p>
              {m.description ? (
                <p className="mt-2 whitespace-pre-line font-serif text-base leading-relaxed text-ink">{m.description}</p>
              ) : (
                <p className="mt-2 text-sm italic text-mist">Aucune description pour l&apos;instant.</p>
              )}
            </div>

            {proposition?.statut === "pending" && (
              <div className="mt-4 rounded-xl border border-gold/40 bg-gold/10 p-4">
                <p className="qp-overline">En attente de validation depuis le {date(proposition.proposeeLe)}</p>
                {proposition.texte ? (
                  <p className="mt-2 whitespace-pre-line font-serif text-base leading-relaxed text-ink">{proposition.texte}</p>
                ) : (
                  <p className="mt-2 text-sm italic text-mist">Tu as demandé le retrait de ta description.</p>
                )}
                <form action={retirerMaProposition} className="mt-3">
                  <input type="hidden" name="id" value={proposition.id} />
                  <BoutonEnvoi className="text-sm text-mist underline underline-offset-2 hover:text-ink" enCours="Retrait…">
                    Retirer cette proposition
                  </BoutonEnvoi>
                </form>
              </div>
            )}

            {proposition?.statut === "rejected" && (
              <div className="mt-4 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-ink">
                <p className="qp-overline !text-danger">Proposition du {date(proposition.proposeeLe)} refusée</p>
                <p className="mt-2 leading-relaxed">
                  {proposition.motifRefus
                    ? `Motif : ${proposition.motifRefus}`
                    : "L'administration n'a pas précisé de motif."}{" "}
                  Ton texte est repris ci-dessous pour que tu puisses le retravailler.
                </p>
                <form action={effacerMonRefus} className="mt-3">
                  <input type="hidden" name="id" value={proposition.id} />
                  <BoutonEnvoi className="text-sm text-mist underline underline-offset-2 hover:text-ink" enCours="…">
                    Effacer ce refus
                  </BoutonEnvoi>
                </form>
              </div>
            )}

            <div className="mt-5">
              <FormulaireDescription
                action={proposerMaDescription}
                initial={proposition ? proposition.texte : (m.description ?? "")}
              />
              <p className="mt-3 text-xs text-mist">
                Laisser le champ vide demande le retrait de ta description. Ta photo, ton nom et ton grade se changent
                auprès de l&apos;administration.
              </p>
            </div>
          </>
        ) : (
          <>
            <p className="mb-5 max-w-2xl text-sm leading-relaxed text-mist">
              Visibles de toi et de l&apos;administration seulement : rien de ce que tu écris ici n&apos;apparaît sur le
              site. Tout est facultatif.
            </p>
            <FormulaireInfos action={enregistrerMesInfos} valeurs={Object.fromEntries(infos)} />
          </>
        )}
      </PanneauOnglets>
    </>
  );
}
