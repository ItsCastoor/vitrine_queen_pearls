import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { MODELES_DIPLOME, type ModeleDiplome } from "@/lib/examens/diplome-modele";
import { IDS_NIVEAUX } from "@/lib/niveaux";

/**
 * Prépare les fonds de diplôme (`npm run diplomes:preparer -- <dossier>`) : lit les images du club
 * (`debutant.*`, `intermediaire.*`, `avance.*` — png, webp ou jpg) et écrit
 * `assets/diplomes/<niveau>.png` SANS les pointillés, pour que la date et le nom s'écrivent à leur
 * place. À ne relancer que si le club change ses images : le résultat est versionné.
 *
 * Chaque pointillé est effacé en recopiant, colonne par colonne, une interpolation entre le pixel
 * juste au-dessus et le pixel juste en dessous de la bande : le fond (un cheval pâle, des
 * dorures) est doux à cet endroit, et une bande de 4 à 7 pixels ne laisse aucune trace visible.
 */

const MARGE = 3;

async function preparer(dossier: string, m: ModeleDiplome): Promise<string> {
  const source = readdirSync(dossier).find(
    (f) => f.toLowerCase().startsWith(m.niveau) && /\.(png|webp|jpe?g)$/i.test(f),
  );
  if (!source) throw new Error(`Aucune image « ${m.niveau}.* » dans ${dossier}.`);

  const { data, info } = await sharp(join(dossier, source)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== m.largeur || info.height !== m.hauteur) {
    throw new Error(
      `${source} fait ${info.width}×${info.height}, le modèle attend ${m.largeur}×${m.hauteur} : ` +
        "les cadres de lib/examens/diplome-modele.ts sont mesurés sur cette taille, à remesurer.",
    );
  }
  const c = info.channels;
  const pixel = (x: number, y: number, k: number) => data[(y * info.width + x) * c + k];

  for (const r of m.pointilles) {
    const haut = Math.max(0, r.y0 - MARGE - 1);
    const bas = Math.min(info.height - 1, r.y1 + MARGE + 1);
    const x0 = Math.max(0, r.x0 - MARGE);
    const x1 = Math.min(info.width - 1, r.x1 + MARGE);
    for (let x = x0; x <= x1; x++) {
      for (let y = haut + 1; y < bas; y++) {
        const t = (y - haut) / (bas - haut);
        for (let k = 0; k < c; k++) {
          data[(y * info.width + x) * c + k] = Math.round(pixel(x, haut, k) * (1 - t) + pixel(x, bas, k) * t);
        }
      }
    }
  }

  const sortie = join("assets", "diplomes", `${m.niveau}.png`);
  await sharp(data, { raw: { width: info.width, height: info.height, channels: c } })
    .png({ compressionLevel: 9 })
    .toFile(sortie);
  return sortie;
}

async function main() {
  const dossier = process.argv[2];
  if (!dossier) {
    console.error("Usage : npm run diplomes:preparer -- <dossier des trois images>");
    process.exit(1);
  }
  mkdirSync(join("assets", "diplomes"), { recursive: true });
  for (const niveau of IDS_NIVEAUX) {
    console.log("✔", await preparer(dossier, MODELES_DIPLOME[niveau]));
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
