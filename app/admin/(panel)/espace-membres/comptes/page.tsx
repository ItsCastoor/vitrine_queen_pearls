import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/permissions";
import { comptesConnus, fiches } from "@/lib/membre/fiches";
import { rapprocher } from "@/lib/membre/rapprochement";
import { nombrePropositionsEnAttente } from "@/lib/membre/queries";
import { LiaisonFiches } from "@/components/admin/LiaisonFiches";
import { OngletsSororite } from "@/components/admin/OngletsSororite";
import { messageDe } from "@/lib/messages";
import { AVERTISSEMENTS_ROLES } from "@/lib/discord/niveaux-messages";
import { lierFiches } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Équipe & membres · Comptes Discord" };

/**
 * Relier chaque fiche « Équipe & membres » à son compte Discord — un onglet de
 * « Équipe & membres » (`OngletsSororite`), gardé comme lui par le module « staff ».
 * Venu de l'ancien écran des absences (octobre 2026).
 *
 * Les suggestions ne sont JAMAIS présélectionnées : la liste montre la base, et
 * accepter une suggestion est une case à cocher. Présélectionnée, une suggestion
 * refusée revenait choisie et se réécrivait au premier « Enregistrer » donné pour
 * une autre ligne. Rien n'est écrit sans « Enregistrer les liens ».
 */
export default async function ComptesDiscordPage({
  searchParams,
}: {
  searchParams: Promise<{ enregistre?: string; erreur?: string; fiches?: string; roles?: string }>;
}) {
  await requirePermission("staff");

  const { enregistre, erreur, fiches: fichesEnErreur, roles } = await searchParams;
  const avertissementRoles = messageDe(AVERTISSEMENTS_ROLES, roles);
  const [liste, { comptes, avertissement }, enAttente] = await Promise.all([
    fiches(),
    comptesConnus(),
    // Sans la table des propositions (script pas encore lancé), l'onglet s'affiche sans pastille.
    nombrePropositionsEnAttente().catch(() => 0),
  ]);

  // L'URL ne porte qu'un code et des numéros de fiche : le message se rédige ici.
  const nomDe = (id: string | undefined) => liste.find((f) => String(f.id) === id)?.nom ?? "une fiche";
  const [a, b] = (fichesEnErreur ?? "").split(",");
  const refus =
    erreur === "doublon"
      ? `Le même compte Discord est choisi pour « ${nomDe(a)} » et « ${nomDe(b)} ». Rien n'a été enregistré.`
      : erreur === "perime"
        ? `Le lien de « ${nomDe(a)} » a changé depuis l'ouverture de la page (autre onglet ou autre administratrice). Rien n'a été enregistré : voici les liens à jour, recommencez.`
        : erreur === "illisible"
          ? `Compte Discord illisible pour « ${nomDe(a)} ». Rien n'a été enregistré.`
          : erreur === "base"
            ? "La base a refusé l'enregistrement — un compte lié entre-temps depuis un autre onglet ? Rien n'a été enregistré : rechargez la page."
            : null;
  const n = Number(enregistre);

  return (
    <div>
      <p className="qp-overline mb-1">Gestion</p>
      <h1 className="qp-title text-4xl text-ink">Équipe & membres</h1>
      <OngletsSororite actif="comptes" enAttente={enAttente} />
      <p className="mt-4 text-sm text-mist">
        Une recrue acceptée n&apos;a aucun compte relié tant qu&apos;on ne le fait pas ici : sa
        candidature donne son pseudo Discord (sur sa carte, dans « Recrutement »), pas son
        identifiant.
      </p>
      {avertissementRoles && (
        <p role="alert" className="mt-4 rounded border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-ink">
          {avertissementRoles}
        </p>
      )}
      <LiaisonFiches
        liste={liste}
        comptes={comptes}
        suggestions={rapprocher(liste, comptes)}
        avertissement={avertissement}
        refus={refus}
        nbEnregistres={enregistre !== undefined && Number.isInteger(n) && n >= 0 ? n : null}
        action={lierFiches}
      />
    </div>
  );
}
