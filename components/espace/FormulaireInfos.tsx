"use client";

import { useActionState } from "react";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { AlerteRefus } from "./AlerteRefus";
import { INFOS_PRIVEES } from "@/lib/membre/infos";
import type { EtatFormulaire } from "@/app/(site)/espace/actions";

/** Après un refus, chaque champ revient avec ce qui avait été saisi : voir `FormulaireDescription` pour la raison de la clé. */
export function FormulaireInfos({
  action,
  valeurs,
}: {
  action: (etat: EtatFormulaire, formData: FormData) => Promise<EtatFormulaire>;
  valeurs: Record<string, string>;
}) {
  const [etat, envoyer] = useActionState(action, { erreur: null, essai: 0 });
  const valeur = (cle: string) => etat.saisie?.[cle] ?? valeurs[cle] ?? "";

  return (
    // La clé porte aussi les valeurs de la base : voir `FormulaireDescription`.
    <form key={`${etat.essai}|${JSON.stringify(valeurs)}`} action={envoyer} className="space-y-5">
      {INFOS_PRIVEES.map((c) => (
        <label key={c.cle} className="block">
          <span className="qp-overline mb-2 block">{c.libelle}</span>
          {c.type === "ligne" ? (
            <input
              type="text"
              name={c.cle}
              maxLength={c.max}
              defaultValue={valeur(c.cle)}
              className="qp-field"
              aria-describedby={c.aide ? `aide-${c.cle}` : undefined}
            />
          ) : (
            <textarea
              name={c.cle}
              rows={4}
              maxLength={c.max}
              defaultValue={valeur(c.cle)}
              className="qp-field resize-y leading-relaxed"
              aria-describedby={c.aide ? `aide-${c.cle}` : undefined}
            />
          )}
          {c.aide && (
            <span id={`aide-${c.cle}`} className="mt-1.5 block text-xs text-mist">
              {c.aide}
            </span>
          )}
        </label>
      ))}
      <AlerteRefus message={etat.erreur} />
      <BoutonEnvoi className="qp-btn qp-btn--solid w-full sm:w-auto">Enregistrer mes infos</BoutonEnvoi>
    </form>
  );
}
