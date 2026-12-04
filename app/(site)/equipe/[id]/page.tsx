import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFichePublique } from "@/lib/data";
import { etatMembre } from "@/lib/membre/session";
import { PearlDivider } from "@/components/PearlDivider";

export const dynamic = "force-dynamic";

/**
 * Le profil public d'une membre ou d'une personne du staff : sa photo, son grade,
 * son nom et la description qu'elle écrit depuis son espace — publiée seulement
 * après validation de l'administration. Les cartes de la page « Équipe » y mènent.
 */

function idDe(brut: string): number | null {
  // Uniquement des chiffres : « 12abc » ou « 1e3 » ne désignent aucune fiche.
  if (!/^\d{1,12}$/.test(brut)) return null;
  const n = Number(brut);
  return n > 0 ? n : null;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = idDe((await params).id);
  const f = id ? await getFichePublique(id) : null;
  if (!f) return { title: "Profil introuvable" };
  return {
    title: f.name,
    description: (f.description?.trim().slice(0, 160) || `${f.role} — Queen Pearls`),
  };
}

export default async function ProfilPublic({ params }: { params: Promise<{ id: string }> }) {
  const id = idDe((await params).id);
  const f = id ? await getFichePublique(id) : null;
  if (!f) notFound();

  // Sa propre page : un raccourci vers l'endroit où la description se change.
  const e = await etatMembre().catch(() => null);
  const estLaSienne = e?.etat === "connecte" && e.membre.ficheId === f.id;

  return (
    <section className="mx-auto max-w-4xl px-6 pt-16 pb-24">
      <Link href="/equipe" className="qp-navlink text-sm">
        ← Équipe
      </Link>

      <article className="mt-8 grid items-start gap-10 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="relative mx-auto aspect-4/5 w-full max-w-sm overflow-hidden rounded-2xl border border-or/40">
          {f.avatarUrl ? (
            <Image
              src={f.avatarUrl}
              alt={f.name}
              fill
              priority
              className="object-cover"
              sizes="(max-width: 768px) 100vw, 40vw"
            />
          ) : (
            <div className="qp-title flex h-full w-full items-center justify-center bg-gradient-to-br from-rose to-or/30 text-8xl text-or-deep">
              {f.name.charAt(0)}
            </div>
          )}
        </div>

        <div className="text-center md:text-left">
          <p className="qp-overline">{f.isStaff ? "Le Staff" : "Membre de la Maison"}</p>
          <h1 className="qp-title mt-2 text-4xl text-ink md:text-5xl">{f.name}</h1>
          <p className="mt-2 font-serif text-xl text-or-deep">{f.role}</p>
          <PearlDivider />
          {f.description ? (
            <p className="whitespace-pre-line font-serif text-lg leading-relaxed text-greypearl">{f.description}</p>
          ) : (
            <p className="font-serif text-lg italic text-greypearl">
              {estLaSienne ? "Tu n'as pas encore écrit ta description." : "Pas encore de description."}
            </p>
          )}
          {estLaSienne && (
            <Link href="/espace/profil" className="qp-btn mt-8">
              {f.description ? "Modifier ma description" : "Écrire ma description"}
            </Link>
          )}
        </div>
      </article>
    </section>
  );
}
