"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ONGLETS = [
  { href: "/espace", label: "Mes présences" },
  { href: "/espace/graphiques", label: "Mes graphiques" },
  { href: "/espace/profil", label: "Mon profil" },
];

export function OngletsEspace() {
  const chemin = usePathname();
  return (
    <nav aria-label="Mon espace" className="mt-8 flex flex-wrap gap-2 border-b border-gold/25 pb-4">
      {ONGLETS.map((o) => {
        const actif = chemin === o.href;
        return (
          <Link
            key={o.href}
            href={o.href}
            aria-current={actif ? "page" : undefined}
            className={`rounded-full border px-4 py-2 text-xs uppercase tracking-[0.2em] transition ${
              actif
                ? "border-gold-bright bg-gold/15 text-gold-light"
                : "border-gold/30 text-mist hover:border-gold hover:text-ink"
            }`}
          >
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}
