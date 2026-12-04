import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { etatMembre } from "@/lib/membre/session";
import { PageHeader } from "@/components/PageHeader";
import { messageDe } from "@/lib/messages";

export const metadata: Metadata = { title: "Espace membre", robots: { index: false, follow: false } };

/**
 * La porte de l'espace membre. Les refus arrivent en CODE (`?erreur=`) depuis la
 * route de retour de Discord ; c'est ici qu'ils deviennent des phrases.
 */
const ERREURS: Record<string, string> = {
  annule: "Connexion annulée sur Discord. Tu peux réessayer quand tu veux.",
  etat: "La connexion a expiré ou a été ouverte dans un autre onglet. Recommence depuis ce bouton.",
  discord: "Discord n'a pas confirmé ton compte. Réessaie dans un instant.",
  configuration: "La connexion par Discord n'est pas encore activée sur le site. Préviens l'administration.",
  indisponible: "Le site n'arrive pas à lire les fiches pour le moment. Réessaie dans un instant.",
  "sans-fiche":
    "Ton compte Discord n'est relié à aucune fiche du club. L'espace est réservé aux membres : demande à l'administration de relier ton compte à ta fiche.",
  inactive: "Ta fiche n'est plus active. Si c'est une erreur, contacte l'administration.",
};

export default async function Connexion({ searchParams }: { searchParams: Promise<{ erreur?: string }> }) {
  // Déjà connecté : rien à faire ici. Une fiche déliée entre-temps reste, elle,
  // sur cette page, avec son explication. `etatMembre` ne lève pas : base
  // injoignable comprise, cette page s'affiche toujours.
  const etat = await etatMembre();
  if (etat.etat === "connecte") redirect("/espace");
  const { erreur } = await searchParams;
  const message = messageDe(ERREURS, etat.etat === "indisponible" ? "indisponible" : erreur);

  return (
    <>
      <PageHeader
        overline="Réservé aux membres"
        title="Espace membre"
        intro="Tes présences, tes graphiques et ton profil, au même endroit. On s'y connecte avec son compte Discord, celui du serveur du club."
      />
      <section className="mx-auto max-w-xl px-6 pb-24">
        <div className="rounded-2xl border border-gold/30 bg-surface/75 p-8 text-center backdrop-blur-sm">
          {message && (
            <p role="alert" className="mb-6 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-left text-sm leading-relaxed text-danger">
              {message}
            </p>
          )}
          {/* Un lien ordinaire, pas <Link> : il mène à une route qui renvoie chez Discord. */}
          <a href="/api/membre/connexion" className="qp-btn qp-btn--solid w-full">
            Se connecter avec Discord
          </a>
          <p className="mt-5 text-xs leading-relaxed text-mist">
            Le site ne reçoit de Discord que ton identifiant et ton nom d&apos;affichage — ni ton e-mail, ni tes
            messages, ni tes serveurs.
          </p>
        </div>
      </section>
    </>
  );
}
