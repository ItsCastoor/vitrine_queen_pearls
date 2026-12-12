import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getIronSession } from "iron-session";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { staff } from "@/lib/db/schema";
import { estIdDiscord } from "@/lib/discord/ids";
import { COOKIE_MEMBRE, optionsSessionMembre } from "./cle";

/**
 * La session d'un MEMBRE, connecté par Discord.
 *
 * Entièrement séparée de celle de l'admin : autre cookie, autre contenu, et surtout
 * AUTRE CLÉ, dérivée de `SESSION_SECRET` (`cle.ts`) : un cookie d'admin recopié
 * sous ce nom est illisible ici, et l'inverse aussi. La marque `genre` et
 * l'effacement à l'ouverture restent, en seconde ligne.
 *
 * La session ne porte que le compte Discord. Le DROIT d'entrer se relit en base à
 * chaque requête (`etatMembre`) : une fiche déliée ou désactivée ferme l'espace
 * tout de suite — à la différence des permissions de l'admin, figées à la connexion.
 */

interface DonneesSession {
  genre?: "membre";
  discordUserId?: string;
  /** Nom d'affichage Discord à la connexion : il signe les présences annoncées depuis le site. */
  pseudo?: string;
}

function options() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET manquant ou trop court (32 caractères minimum). Voir .env.example.");
  }
  return optionsSessionMembre(secret, process.env.NODE_ENV === "production");
}

async function session() {
  const jar = await cookies();
  const opts = options();
  try {
    return await getIronSession<DonneesSession>(jar, opts);
  } catch (e) {
    // Un sceau d'une autre clé ou expiré rend une session vide ; seul un cookie
    // ABÎMÉ (tronqué, retouché à la main) fait lever. Il ne doit ni emporter la
    // page ni bloquer la connexion : on fait comme s'il n'existait pas, et le
    // prochain `save` l'écrase.
    console.warn("[espace] cookie de session illisible, ignore :", e instanceof Error ? e.message : e);
    const sansLui = {
      get: (nom: string) => (nom === COOKIE_MEMBRE ? undefined : jar.get(nom)),
      set: jar.set.bind(jar),
    };
    return getIronSession<DonneesSession>(sansLui, opts);
  }
}

/** À n'appeler qu'APRÈS avoir vérifié que ce compte a une fiche active. */
export async function ouvrirSessionMembre(discordUserId: string, pseudo: string): Promise<void> {
  const s = await session();
  // Rien de ce que portait un cookie précédent ne survit : la session repart de
  // ces trois champs, et de rien d'autre.
  for (const cle of Object.keys(s) as (keyof DonneesSession)[]) delete s[cle];
  s.genre = "membre";
  s.discordUserId = discordUserId;
  s.pseudo = pseudo;
  await s.save();
}

export async function fermerSessionMembre(): Promise<void> {
  const s = await session();
  s.destroy();
}

export interface Membre {
  discordUserId: string;
  pseudo: string;
  ficheId: number;
  nom: string;
  grade: string;
  photo: string | null;
  estStaff: boolean;
  description: string | null;
  /** Valeur brute de la fiche : `niveauxVisibles` (lib/niveaux.ts) la normalise. Nul = non attribué. */
  niveau: string | null;
}

export type EtatMembre =
  | { etat: "connecte"; membre: Membre }
  | { etat: "anonyme" }
  /** La base ne répond pas : on ne sait pas, et on ne laisse pas entrer. */
  | { etat: "indisponible" }
  /** Une session valide, mais plus aucune fiche active ne porte ce compte. */
  | { etat: "sans-fiche" }
  | { etat: "inactive" };

/** Une fois par rendu : la page, sa mise en page et ses composants posent la même question. */
export const etatMembre = cache(async (): Promise<EtatMembre> => {
  const s = await session();
  if (s.genre !== "membre" || !estIdDiscord(s.discordUserId)) return { etat: "anonyme" };

  let fiche;
  try {
    [fiche] = await db
      .select({
        id: staff.id,
        name: staff.name,
        role: staff.role,
        avatarUrl: staff.avatarUrl,
        isStaff: staff.isStaff,
        isActive: staff.isActive,
        description: staff.description,
        niveau: staff.niveau,
      })
      .from(staff)
      .where(eq(staff.discordUserId, s.discordUserId))
      .limit(1);
  } catch (e) {
    // Une base injoignable ne vaut ni « connecté » ni « anonyme » : la page de
    // connexion le DIT, au lieu de l'écran d'erreur générique.
    console.error("[espace] lecture de la fiche impossible :", e);
    return { etat: "indisponible" };
  }

  if (!fiche) return { etat: "sans-fiche" };
  if (!fiche.isActive) return { etat: "inactive" };
  return {
    etat: "connecte",
    membre: {
      discordUserId: s.discordUserId,
      pseudo: s.pseudo || fiche.name,
      ficheId: fiche.id,
      nom: fiche.name,
      grade: fiche.role,
      photo: fiche.avatarUrl,
      estStaff: fiche.isStaff,
      description: fiche.description,
      niveau: fiche.niveau,
    },
  };
});

/**
 * Le membre connecté, sinon retour à la page de connexion.
 *
 * À appeler dans CHAQUE page et CHAQUE action de l'espace : une Server Action se
 * joint par un POST direct, sans passer par la page qui la montre, et la mise en
 * page ne se réexécute pas à chaque navigation.
 */
export async function exigerMembre(): Promise<Membre> {
  const e = await etatMembre();
  if (e.etat === "connecte") return e.membre;
  redirect(e.etat === "anonyme" ? "/espace/connexion" : `/espace/connexion?erreur=${e.etat}`);
}
