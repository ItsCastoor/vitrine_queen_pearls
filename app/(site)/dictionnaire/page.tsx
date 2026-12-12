import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { etatMembre } from "@/lib/membre/session";
import { figuresPourLecteur } from "@/lib/dictionnaire/queries";
import { groupesPourLecteur, lienSur, type Figure } from "@/lib/dictionnaire/core";
import { NIVEAUX, libelleDuNiveau, niveauxVisibles, normaliserNiveau } from "@/lib/niveaux";
import { PageHeader } from "@/components/PageHeader";

export const dynamic = "force-dynamic";
// Le contenu dépend de qui regarde : rien à indexer, et rien à mettre en cache partagé.
export const metadata: Metadata = { title: "Dictionnaire", robots: { index: false, follow: false } };

function CarteFigure({ f }: { f: Figure }) {
  const video = lienSur(f.videoUrl);
  return (
    <article className="qp-card flex flex-col overflow-hidden">
      {f.imageUrl && (
        <div className="relative aspect-[4/3] w-full bg-nacre">
          <Image src={f.imageUrl} alt={`Schéma : ${f.name}`} fill sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="object-contain" />
        </div>
      )}
      <div className="flex flex-1 flex-col p-5">
        <h4 className="qp-title text-2xl text-ink">{f.name}</h4>
        {f.description && <p className="mt-3 whitespace-pre-line leading-relaxed text-greypearl">{f.description}</p>}
        {video && (
          <a
            href={video}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 text-sm text-gold-light underline underline-offset-2 hover:text-gold-bright"
          >
            Voir la vidéo <span className="sr-only">(s&apos;ouvre dans un nouvel onglet)</span>
          </a>
        )}
      </div>
    </article>
  );
}

function Grille({ titre, entrees }: { titre: string; entrees: Figure[] }) {
  if (entrees.length === 0) return null;
  return (
    <div className="mt-8">
      <h3 className="qp-overline mb-4">{titre}</h3>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {entrees.map((f) => (
          <CarteFigure key={f.id} f={f} />
        ))}
      </div>
    </div>
  );
}

function Porte({ message, lien }: { message: string; lien: React.ReactNode }) {
  return (
    <section className="mx-auto max-w-xl px-6 pb-24">
      <div className="rounded-2xl border border-gold/30 bg-surface/75 p-8 text-center backdrop-blur-sm">
        <p className="leading-relaxed text-greypearl">{message}</p>
        <div className="mt-6">{lien}</div>
      </div>
    </section>
  );
}

export default async function DictionnairePage() {
  const etat = await etatMembre();

  const entete = (
    <PageHeader
      overline="Réservé aux membres"
      title="Dictionnaire"
      intro="Les figures de dressage du club, rangées par niveau. Chacune ne se montre qu'à partir du niveau où on l'apprend."
    />
  );

  if (etat.etat === "indisponible") {
    return (
      <>
        {entete}
        <Porte message="Le site n'arrive pas à lire les fiches pour le moment. Réessaie dans un instant." lien={null} />
      </>
    );
  }

  if (etat.etat !== "connecte") {
    return (
      <>
        {entete}
        <Porte
          message={
            etat.etat === "anonyme"
              ? "Le Dictionnaire est réservé aux membres du club. Connecte-toi avec ton compte Discord pour voir les figures de ton niveau."
              : "Ton compte Discord n'est relié à aucune fiche active du club : le Dictionnaire est réservé aux membres. Demande à l'administration de relier ton compte à ta fiche."
          }
          lien={
            etat.etat === "anonyme" ? (
              // Un lien ordinaire, pas <Link> : il mène à une route qui renvoie chez Discord.
              <a href="/api/membre/connexion" className="qp-btn qp-btn--solid w-full">
                Se connecter avec Discord
              </a>
            ) : (
              <Link href={`/espace/connexion?erreur=${etat.etat}`} className="qp-btn w-full">
                Pourquoi ?
              </Link>
            )
          }
        />
      </>
    );
  }

  const lecteur = { niveau: etat.membre.niveau, estStaff: etat.membre.estStaff };
  const visibles = niveauxVisibles(lecteur);

  // Lecture STRICTE : une base qui ne répond pas ne doit pas se lire « le Dictionnaire est vide ».
  let figures: Figure[] | null = null;
  try {
    figures = await figuresPourLecteur(lecteur);
  } catch (e) {
    console.error("[dictionnaire] lecture impossible :", e);
  }

  if (figures === null) {
    return (
      <>
        {entete}
        <Porte message="Le Dictionnaire n'a pas pu être lu pour le moment. Réessaie dans un instant." lien={null} />
      </>
    );
  }

  const groupes = groupesPourLecteur(figures, lecteur);
  const verrouilles = NIVEAUX.filter((n) => !visibles.includes(n.id));
  const monNiveau = normaliserNiveau(etat.membre.niveau);

  return (
    <>
      {entete}
      <section className="mx-auto max-w-6xl px-6 pb-24">
        <p className="text-center text-sm text-mist">
          {etat.membre.estStaff
            ? "Tu vois tous les niveaux."
            : `Ton niveau : ${libelleDuNiveau(monNiveau ?? "debutant")}${monNiveau ? "" : " (par défaut)"}.`}
        </p>

        {groupes.map((g) => (
          <div key={g.niveau} className="mt-12">
            <h2 className="qp-title border-b border-gold/25 pb-3 text-4xl text-ink">{g.libelle}</h2>
            {g.bases.length === 0 && g.figures.length === 0 ? (
              <p className="mt-6 font-serif text-lg text-greypearl">Aucune figure à ce niveau pour l&apos;instant.</p>
            ) : (
              <>
                <Grille titre="Les bases" entrees={g.bases} />
                <Grille titre="Les figures" entrees={g.figures} />
              </>
            )}
          </div>
        ))}

        {verrouilles.map((n) => (
          <div key={n.id} className="mt-12 rounded-2xl border border-dashed border-gold/30 p-8 text-center">
            <h2 className="qp-title text-3xl text-mist">{n.libelle}</h2>
            <p className="mt-2 text-sm text-mist">Ces figures s&apos;ouvrent quand tu passes ce niveau.</p>
          </div>
        ))}
      </section>
    </>
  );
}
