"use client";

import { useActionState, useState } from "react";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { AlerteRefus } from "./AlerteRefus";
import { DESCRIPTION_MAX } from "@/lib/membre/regles";
import type { EtatFormulaire } from "@/app/(site)/espace/actions";

/**
 * Proposer sa description. Composant client pour une seule raison : un refus doit
 * s'afficher SANS perdre la saisie (`useActionState`). Toutes les règles sont
 * revérifiées par l'action.
 *
 * React 19 remet le formulaire à zéro après CHAQUE action, refus compris. Les champs
 * des formulaires de l'espace sont donc NON contrôlés (`defaultValue`, que la remise
 * à zéro respecte — menus compris), et le formulaire se remonte sur la saisie
 * renvoyée par l'action (`key={etat.essai}`). Un menu CONTRÔLÉ revenait sur sa
 * première option pendant que l'état gardait l'ancien choix : l'envoi suivant
 * enregistrait une valeur que personne n'avait choisie (constaté en revue).
 *
 * La clé porte AUSSI les valeurs de la base : un champ non contrôlé ignore un
 * nouveau `defaultValue`. Sans elles, un texte changé ailleurs (autre onglet,
 * administration) laissait le formulaire sur l'ancien, que l'envoi suivant réécrivait.
 */
function Zone({ texte }: { texte: string }) {
  const [longueur, setLongueur] = useState(texte.length);
  return (
    <>
      <label className="block">
        <span className="qp-overline mb-2 block">Ta description</span>
        <textarea
          name="description"
          rows={7}
          maxLength={DESCRIPTION_MAX}
          defaultValue={texte}
          onChange={(e) => setLongueur(e.target.value.length)}
          className="qp-field resize-y leading-relaxed"
          aria-describedby="description-compte"
        />
      </label>
      <p id="description-compte" className="text-right text-xs text-mist tabular-nums">
        {longueur} / {DESCRIPTION_MAX}
      </p>
    </>
  );
}

export function FormulaireDescription({
  action,
  initial,
}: {
  action: (etat: EtatFormulaire, formData: FormData) => Promise<EtatFormulaire>;
  initial: string;
}) {
  const [etat, envoyer] = useActionState(action, { erreur: null, essai: 0 });

  return (
    // La clé porte aussi le texte de la base : voir plus haut.
    <form key={`${etat.essai}|${initial}`} action={envoyer} className="space-y-3">
      <Zone texte={etat.saisie?.description ?? initial} />
      <AlerteRefus message={etat.erreur} />
      <BoutonEnvoi className="qp-btn qp-btn--solid w-full sm:w-auto" enCours="Envoi…">
        Proposer cette description
      </BoutonEnvoi>
    </form>
  );
}
