import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/permissions";
import { requireAdmin } from "@/lib/auth/session";
import { aujourdHuiIci } from "@/lib/dates";
import { FormulaireNouvelExamen } from "@/components/admin/FormulaireNouvelExamen";
import { fichesPourExamen } from "@/lib/examens/queries";
import { libelleDuNiveauExamine } from "@/lib/examens/core";
import { normaliserNiveau } from "@/lib/niveaux";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nouvel examen" };

/**
 * Ouvrir un examen : on choisit la fiche, le niveau (celui de la fiche par défaut) et la date ; la grille
 * est composée d'après le Dictionnaire à cet instant, puis photographiée. Un examen déjà passé avant le
 * site se saisit « sans grille ». Les refus reviennent dans le formulaire (voir `FormulaireNouvelExamen`).
 */
export default async function NouvelExamenPage() {
  await requirePermission("examens");
  const session = await requireAdmin();
  const fiches = (await fichesPourExamen()).map((f) => {
    const n = normaliserNiveau(f.niveau);
    return { id: f.id, nom: f.nom, niveauLibelle: n ? libelleDuNiveauExamine(n) : "non classée (débutante)" };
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
        <FormulaireNouvelExamen fiches={fiches} aujourdHui={aujourdHuiIci()} evaluatrice={session.username ?? ""} />
      )}
    </div>
  );
}
