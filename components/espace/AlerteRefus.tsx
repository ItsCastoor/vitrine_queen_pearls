"use client";

import { useEffect, useRef } from "react";

/**
 * Le refus d'un formulaire de l'espace, qui PREND LE FOCUS en apparaissant.
 *
 * Le formulaire se remonte après chaque refus (voir `FormulaireDescription`) : le champ
 * qui avait le focus disparaît, et le focus retombait sur la page entière — au
 * clavier, Tab repartait du haut. Le message le reprend : on lit le refus, et le
 * champ à corriger est juste à côté.
 */
export function AlerteRefus({ message }: { message: string | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) ref.current?.focus();
  }, [message]);
  if (!message) return null;
  return (
    <p
      ref={ref}
      role="alert"
      tabIndex={-1}
      className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger outline-none focus-visible:ring-2 focus-visible:ring-danger/60"
    >
      {message}
    </p>
  );
}
