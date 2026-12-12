import Image from "next/image";
import Link from "next/link";
import { exigerMembre } from "@/lib/membre/session";
import { libelleDuNiveau, normaliserNiveau } from "@/lib/niveaux";
import { OngletsEspace } from "@/components/espace/OngletsEspace";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { seDeconnecter } from "../actions";

/**
 * L'en-tête de l'espace membre : qui est connecté, les onglets, la déconnexion.
 *
 * La garde d'ici ne SUFFIT PAS : une mise en page ne se réexécute pas à chaque
 * navigation entre ses pages. Chaque page et chaque action redemandent le membre.
 */
export default async function EspaceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const m = await exigerMembre();

  return (
    <div className="mx-auto max-w-5xl px-4 pt-14 pb-24 sm:px-6">
      <header className="flex flex-wrap items-center gap-5">
        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full border border-gold/50">
          {m.photo ? (
            <Image src={m.photo} alt="" fill sizes="80px" className="object-cover" />
          ) : (
            <div className="qp-title flex h-full w-full items-center justify-center bg-gradient-to-br from-haze to-gold/30 text-3xl text-gold-light">
              {m.nom.charAt(0)}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="qp-overline">Mon espace</p>
          <h1 className="qp-title mt-1 text-4xl text-ink">{m.nom}</h1>
          <p className="mt-1 text-sm text-mist">
            {m.grade} ·{" "}
            {!m.estStaff && <>niveau {libelleDuNiveau(normaliserNiveau(m.niveau) ?? "debutant").toLowerCase()} · </>}
            <Link href={`/equipe/${m.ficheId}`} className="text-gold-light underline underline-offset-2 hover:text-gold-bright">
              mon profil public
            </Link>{" "}
            ·{" "}
            <Link href="/dictionnaire" className="text-gold-light underline underline-offset-2 hover:text-gold-bright">
              dictionnaire
            </Link>
          </p>
        </div>
        <form action={seDeconnecter}>
          <BoutonEnvoi className="qp-btn !px-5 !py-2" enCours="Déconnexion…">
            Se déconnecter
          </BoutonEnvoi>
        </form>
      </header>

      <OngletsEspace />

      <div className="mt-6 space-y-4">{children}</div>
    </div>
  );
}
