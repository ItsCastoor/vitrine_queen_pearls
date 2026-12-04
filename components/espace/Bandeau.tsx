/** Le résultat d'une action, en tête de page. `ton` « erreur » pour un refus. */
export function Bandeau({ ton = "ok", children }: { ton?: "ok" | "erreur"; children: React.ReactNode }) {
  return (
    <p
      role={ton === "erreur" ? "alert" : "status"}
      className={`rounded-xl border px-5 py-4 text-sm leading-relaxed ${
        ton === "erreur"
          ? "border-danger/40 bg-danger/10 text-danger"
          : "border-gold/40 bg-gold/10 text-gold-light"
      }`}
    >
      {children}
    </p>
  );
}
