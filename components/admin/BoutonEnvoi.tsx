"use client";

import { useFormStatus } from "react-dom";

/**
 * Bouton de soumission qui se désarme pendant le vol de l'action.
 *
 * Le seul composant client du planning, et il ne porte aucune donnée : la base
 * est au bout d'un tunnel SSH, une écriture prend deux à trois cents
 * millisecondes pendant lesquelles rien ne bouge à l'écran. Un second clic
 * d'impatience sur « Ajouter » crée une seconde activité sur le site public —
 * `addOccurrence` est un simple insert, sans index unique pour l'en empêcher.
 */
export function BoutonEnvoi({
  children,
  className,
  enCours = "Enregistrement…",
}: {
  children: React.ReactNode;
  className: string;
  enCours?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className={`${className} disabled:cursor-progress disabled:opacity-60`}
    >
      {pending ? enCours : children}
    </button>
  );
}
