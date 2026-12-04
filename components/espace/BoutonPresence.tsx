"use client";

import { useActionState, useEffect, useRef } from "react";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { changerPresence, type EtatPresence } from "@/app/(site)/espace/actions";

/**
 * Ce que la personne peut faire d'une activité au programme : « Je viens » / « Je ne
 * viens plus » tant qu'elle n'a pas commencé, puis l'état verrouillé (« ✓ Tu étais
 * là » / « — »). SUR PLACE : l'action rend son message ici (`useActionState`) et
 * redessine la page (compteur, boutons) sans navigation — une redirection ramenait
 * la page en haut à chaque clic.
 *
 * Les DEUX états vivent dans ce composant, et le message à une place fixe : un refus
 * « Trop tard » redessine la page, où l'activité paraît désormais commencée. Rendu
 * ailleurs, l'état verrouillé démontait le bouton avec son message — l'écran disait
 * « ✓ Tu étais là » à celle qui venait de dire qu'elle ne venait pas, sans un mot du
 * refus.
 *
 * Le bouton envoie l'intention qu'il AFFICHE (`venir` / `retirer`), jamais
 * « l'inverse de l'état » : deux clics écrivent deux fois la même chose. Un succès
 * s'annonce (`role="status"`) sans voler le focus — on enchaîne souvent plusieurs
 * activités ; un refus PREND le focus (comme `AlerteRefus`) : le bouton qui l'avait
 * a pu disparaître.
 */
export function BoutonPresence({
  cle,
  semaine,
  annoncee,
  commencee,
  libelle,
}: {
  cle: string;
  semaine: string;
  annoncee: boolean;
  /** Commencée : verrouillée, plus de bouton. */
  commencee: boolean;
  /** « Dressage, mardi 3 novembre à 20h » : dix boutons « Je viens » se ressemblent tous pour un lecteur d'écran. */
  libelle: string;
}) {
  const [etat, envoyer] = useActionState<EtatPresence, FormData>(changerPresence, { ton: null, message: null });
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (etat.ton === "erreur") message.current?.focus();
  }, [etat]);

  let contenu: React.ReactNode = null;
  if (commencee) {
    contenu = annoncee ? (
      <p className="text-sm text-gold-light">
        <span aria-hidden>✓ </span>Tu étais là
        <span className="sr-only"> (activité commencée : ta présence ne se change plus)</span>
      </p>
    ) : (
      <p className="text-sm text-mist">
        <span aria-hidden>—</span>
        <span className="sr-only">{"Tu n'avais pas dit venir (activité commencée : ta présence ne se change plus)"}</span>
      </p>
    );
  } else if (!etat.perimee) {
    contenu = (
      <form action={envoyer} className="flex flex-wrap items-center justify-end gap-3">
        <input type="hidden" name="cle" value={cle} />
        <input type="hidden" name="semaine" value={semaine} />
        <input type="hidden" name="intention" value={annoncee ? "retirer" : "venir"} />
        {annoncee && (
          <span className="text-sm text-gold-light">
            <span aria-hidden>✓ </span>Tu viens
          </span>
        )}
        <BoutonEnvoi className={annoncee ? "qp-btn !px-4 !py-2" : "qp-btn qp-btn--solid !px-4 !py-2"} enCours="Envoi…">
          {annoncee ? "Je ne viens plus" : "Je viens"}
          <span className="sr-only">{` : ${libelle}`}</span>
        </BoutonEnvoi>
      </form>
    );
  }

  return (
    <div className="flex max-w-xs flex-col items-end gap-2">
      {contenu}
      {etat.message && (
        <p
          ref={message}
          role={etat.ton === "erreur" ? "alert" : "status"}
          tabIndex={etat.ton === "erreur" ? -1 : undefined}
          className={`text-right text-xs leading-snug outline-none focus-visible:ring-2 focus-visible:ring-danger/60 ${
            etat.ton === "erreur" ? "text-danger" : "text-mist"
          }`}
        >
          {etat.message}
        </p>
      )}
    </div>
  );
}
