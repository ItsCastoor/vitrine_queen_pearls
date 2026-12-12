import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/permissions";
import { requireAdmin } from "@/lib/auth/session";
import { aujourdHuiIci } from "@/lib/dates";
import { DocumentExamen } from "@/components/admin/DocumentExamen";
import { fichesPourExamen } from "@/lib/examens/queries";
import { libelleDuNiveauExamine, niveauAPasser } from "@/lib/examens/core";
import { normaliserNiveau } from "@/lib/niveaux";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nouvel examen" };

/**
 * Ouvrir un examen : la page EST la grille d'évaluation du club (`DocumentExamen`) — on choisit la
 * candidate, on coche chaque ligne, et tout s'enregistre d'un geste. La grille est celle du document, fixe,
 * et ne dépend pas du Dictionnaire. Un examen déjà passé avant le site se coche « sans grille ». Les refus
 * reviennent dans le formulaire avec ce qui était coché.
 */
export default async function NouvelExamenPage() {
  await requirePermission("examens");
  const session = await requireAdmin();
  const fiches = (await fichesPourExamen()).map((f) => {
    const n = normaliserNiveau(f.niveau);
    return {
      id: f.id,
      nom: f.nom,
      niveauLibelle: n ? libelleDuNiveauExamine(n) : "non classée (débutante)",
      niveauId: niveauAPasser(f.niveau),
    };
  });

  return (
    <div>
      <Link href="/admin/examens" className="text-xs text-or-deep underline">
        ← Les examens
      </Link>
      <p className="qp-overline mt-4 mb-1">Examens</p>
      <h1 className="qp-title text-4xl text-ink">Nouvel examen</h1>

      {fiches.length === 0 ? (
        <p className="mt-8 text-sm text-ink/70">Aucune fiche active : il n&apos;y a personne à examiner.</p>
      ) : (
        <DocumentExamen
          mode="creation"
          fiches={fiches}
          aujourdHui={aujourdHuiIci()}
          valeurs={{
            date: aujourdHuiIci(),
            evaluatrice: session.username ?? "",
            cheval: "",
            lieu: "",
            observations: "",
            noteManuelle: "",
            resultat: null,
          }}
        />
      )}
    </div>
  );
}
