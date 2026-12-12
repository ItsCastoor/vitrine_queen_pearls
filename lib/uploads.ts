import "server-only";
import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { db } from "@/lib/db/client";
import { media } from "@/lib/db/schema";

export const UPLOAD_CATEGORIES = [
  "gallery",
  "events",
  "staff",
  "posts",
  "partners",
  "outfits",
  "hall-of-fame",
  "dictionnaire",
  "seances",
  "misc",
] as const;

export type UploadCategory = (typeof UPLOAD_CATEGORIES)[number];

const MAX_SIZE = 10 * 1024 * 1024; // 10 Mo

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

/**
 * Les seuls types qu'une photo de séance accepte : pas de vidéo.
 *
 * `MIME_EXT` est commun à tout le site et contient `video/mp4` — la galerie en
 * a besoin. Le champ « Ajouter des photos » porte bien un `accept` limité aux
 * images, mais `accept` n'est qu'un filtre d'affichage : on peut basculer sur
 * « Tous les fichiers » et choisir un .mp4, qui finissait rendu par la modale
 * publique en `<img src="….mp4">`, soit une case vide au milieu des photos.
 *
 * On ne va PAS plus loin en inspectant les premiers octets. Ce serait vain ici
 * — une seule administratrice, aucun dépôt public — et risqué : un AVIF de
 * marque majeure `mif1`, forme pourtant courante, se fait prendre pour du MP4
 * par une lecture naïve de l'en-tête ISO-BMFF, et un fichier parfaitement
 * valide serait refusé. Un garde-fou qui rejette du bon contenu vaut moins que
 * pas de garde-fou.
 */
export const TYPES_IMAGE = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
] as const;

export interface SavedUpload {
  url: string;
  filename: string;
  mime: string;
  size: number;
}

export function isUploadCategory(value: string): value is UploadCategory {
  return (UPLOAD_CATEGORIES as readonly string[]).includes(value);
}

/**
 * Écrit un fichier envoyé, et renvoie son URL publique.
 *
 * `typesAcceptes` restreint ce qui passe, au-delà de la liste générale : une
 * photo de séance doit être une image, alors que la galerie accepte aussi des
 * vidéos. Sans ce paramètre, un .mp4 choisi dans « Ajouter des photos » était
 * accepté, puis rendu par la modale publique en `<img src="….mp4">` — une case
 * vide au milieu des photos, que rien ne distinguait d'une vignette en cours de
 * chargement.
 */
export async function saveUpload(
  file: File,
  category: UploadCategory,
  typesAcceptes: readonly string[] = Object.keys(MIME_EXT),
): Promise<SavedUpload> {
  if (file.size === 0) {
    throw new Error("Fichier vide.");
  }
  if (file.size > MAX_SIZE) {
    throw new Error("Fichier trop volumineux (10 Mo maximum).");
  }

  if (!typesAcceptes.includes(file.type)) {
    throw new Error(`Type de fichier non autorisé : ${file.type || "inconnu"}.`);
  }
  const ext = MIME_EXT[file.type];
  if (!ext) {
    throw new Error(`Type de fichier non autorisé : ${file.type || "inconnu"}.`);
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  const filename = `${randomUUID()}.${ext}`;
  const relDir = path.posix.join("/uploads", category);
  const relPath = path.posix.join(relDir, filename);

  const absDir = path.join(process.cwd(), "public", "uploads", category);
  await fs.mkdir(absDir, { recursive: true });

  await fs.writeFile(path.join(absDir, filename), buffer);

  await db.insert(media).values({
    filename,
    path: relPath,
    mime: file.type,
    size: file.size,
  });

  return { url: relPath, filename, mime: file.type, size: file.size };
}
