import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { figures } from "@/lib/db/schema";
import { niveauxVisibles, type Lecteur } from "@/lib/niveaux";
import type { Figure } from "./core";

/**
 * Les entrées PUBLIÉES des niveaux que ce lecteur voit — et d'elles seules : la requête ne
 * lit jamais le contenu d'un niveau supérieur, il n'a donc aucune chance de se retrouver dans
 * la page. Les entrées d'un niveau plus haut ne sont même pas comptées.
 *
 * Lecture STRICTE (elle lève) : la page rend « Le Dictionnaire n'a pas pu être lu » au lieu de
 * « aucune figure pour l'instant », qui annoncerait un Dictionnaire vide à qui l'attend.
 */
export async function figuresPourLecteur(lecteur: Lecteur): Promise<Figure[]> {
  return db
    .select({
      id: figures.id,
      name: figures.name,
      kind: figures.kind,
      level: figures.level,
      description: figures.description,
      imageUrl: figures.imageUrl,
      videoUrl: figures.videoUrl,
      sortOrder: figures.sortOrder,
    })
    .from(figures)
    .where(and(eq(figures.isPublished, true), inArray(figures.level, niveauxVisibles(lecteur))))
    .orderBy(asc(figures.sortOrder), asc(figures.name), asc(figures.id));
}
