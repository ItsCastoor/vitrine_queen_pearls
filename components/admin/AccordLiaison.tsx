"use client";

import { useEffect, useRef } from "react";

/**
 * Empêche la case « Lier à … » et la liste d'une même fiche de se contredire.
 *
 * Choisir un compte dans la liste décoche la suggestion ; cocher la suggestion
 * remet la liste sur « aucun ». Sans cela l'écran pouvait montrer la case cochée
 * pour un compte et la liste sur un autre, et rien ne disait lequel partirait.
 *
 * Les champs restent ordinaires (non contrôlés) : sans JavaScript, le serveur
 * applique la même règle — la liste l'emporte.
 */
export function AccordLiaison() {
  const repere = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const form = repere.current?.closest("form");
    if (!form) return;
    const surChangement = (ev: Event) => {
      const cible = ev.target;
      if (cible instanceof HTMLSelectElement && cible.name.startsWith("discord-") && cible.value) {
        const caseAssociee = form.querySelector<HTMLInputElement>(`input[name="accepter-${cible.name.slice(8)}"]`);
        if (caseAssociee) caseAssociee.checked = false;
      }
      if (cible instanceof HTMLInputElement && cible.name.startsWith("accepter-") && cible.checked) {
        const liste = form.querySelector<HTMLSelectElement>(`select[name="discord-${cible.name.slice(9)}"]`);
        if (liste) liste.value = "";
      }
    };
    form.addEventListener("change", surChangement);
    return () => form.removeEventListener("change", surChangement);
  }, []);

  return <span ref={repere} hidden />;
}
