import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { staff } from "@/lib/db/schema";
import { triOrdonne } from "@/lib/admin/ordre";
import { membresDuServeur } from "@/lib/discord/membres";
import { comptesDesPresences } from "@/lib/presences/queries";
import type { CompteDiscord } from "./rapprochement";

/**
 * Fiches « Équipe & membres » et comptes Discord : lectures et écriture du lien.
 *
 * Le lien rattache à une fiche les présences annoncées par le compte, et lui ouvre
 * l'espace membre. Venu de `lib/absences/fiches.ts` (octobre 2026).
 *
 * Les lectures LÈVENT : l'écran de liaison écrit à partir de ce qu'il lit, et un
 * repli vide y présenterait onze fiches « sans compte » qu'un clic sur
 * « Enregistrer » délierait toutes.
 */

export interface Fiche {
  id: number;
  nom: string;
  role: string;
  active: boolean;
  discordUserId: string | null;
  /** Valeur brute (`lib/niveaux.ts`) : sert à poser le rôle Discord de niveau quand un lien change. */
  niveau: string | null;
}

export async function fiches(): Promise<Fiche[]> {
  const rows = await db
    .select({
      id: staff.id,
      nom: staff.name,
      role: staff.role,
      active: staff.isActive,
      discordUserId: staff.discordUserId,
      niveau: staff.niveau,
    })
    .from(staff)
    .orderBy(...triOrdonne(staff));
  return rows;
}

export interface CompteConnu extends CompteDiscord {
  username: string | null;
  /** Le compte a déjà annoncé au moins une présence. */
  aAnnonce: boolean;
  /** `null` quand la liste du serveur n'a pas pu être lue : on ne sait pas. */
  surLeServeur: boolean | null;
}

/**
 * Tous les comptes qu'on peut lier : les membres du serveur, et ceux qui ont
 * annoncé une présence — une personne partie du serveur garde ses présences.
 */
export async function comptesConnus(): Promise<{ comptes: CompteConnu[]; avertissement: string | null }> {
  const [lecture, annonces] = await Promise.all([membresDuServeur(), comptesDesPresences()]);

  const parId = new Map<string, CompteConnu>();
  if (lecture.ok) {
    for (const m of lecture.membres) {
      parId.set(m.id, { id: m.id, pseudo: m.pseudo, username: m.username, noms: [...m.noms], aAnnonce: false, surLeServeur: true });
    }
  }
  for (const a of annonces) {
    const compte = parId.get(a.discordUserId);
    if (compte) {
      compte.aAnnonce = true;
      // Le pseudo d'une annonce est un nom de plus pour le rapprochement.
      if (!compte.noms.includes(a.pseudo)) compte.noms.push(a.pseudo);
    } else {
      parId.set(a.discordUserId, {
        id: a.discordUserId,
        pseudo: a.pseudo,
        username: null,
        noms: [a.pseudo],
        aAnnonce: true,
        surLeServeur: lecture.ok ? false : null,
      });
    }
  }

  const comptes = [...parId.values()].sort((a, b) => a.pseudo.localeCompare(b.pseudo, "fr"));
  return { comptes, avertissement: lecture.ok ? null : lecture.raison };
}

/**
 * Écrit les liens en une transaction : on délie d'abord tout ce qui change, puis
 * on relie. Dans l'autre ordre, échanger deux comptes entre deux fiches
 * heurterait l'index unique à mi-chemin.
 */
export async function ecrireLiens(changements: readonly { ficheId: number; discordUserId: string | null }[]): Promise<void> {
  if (changements.length === 0) return;
  await db.transaction(async (tx) => {
    for (const c of changements) {
      await tx.update(staff).set({ discordUserId: null }).where(eq(staff.id, c.ficheId));
    }
    for (const c of changements) {
      if (c.discordUserId) await tx.update(staff).set({ discordUserId: c.discordUserId }).where(eq(staff.id, c.ficheId));
    }
  });
}
