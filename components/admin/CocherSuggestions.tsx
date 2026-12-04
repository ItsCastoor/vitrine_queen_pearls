"use client";

/**
 * Coche d'un geste toutes les suggestions de l'écran de liaison.
 *
 * Seul geste qui demande du JavaScript : il ne fait que cocher des cases à
 * l'écran. Rien ne part avant « Enregistrer les liens », et chaque case cochée
 * reste visible — on décoche celles qui sont fausses.
 */
export function CocherSuggestions({ nombre }: { nombre: number }) {
  if (nombre === 0) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        const form = e.currentTarget.form;
        form?.querySelectorAll<HTMLInputElement>("input[type=checkbox][data-suggestion]").forEach((c) => {
          // Une fiche pour laquelle un compte a déjà été choisi dans la liste
          // garde ce choix : la suggestion ne l'écrase pas.
          const liste = form.querySelector<HTMLSelectElement>(`select[name="discord-${c.name.slice(9)}"]`);
          if (!liste?.value) c.checked = true;
        });
      }}
      className="rounded-full border border-gold/40 px-4 py-2 text-xs text-gold-light transition hover:bg-gold/10"
    >
      Cocher {nombre === 1 ? "la suggestion" : `les ${nombre} suggestions`}
    </button>
  );
}
