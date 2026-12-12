import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { NiveauId } from "@/lib/niveaux";
import {
  MODELES_DIPLOME,
  TAILLE_TEXTE,
  ajusterTexte,
  dateDuDiplome,
  hautDuTexte,
  nomImprimable,
  type Cadre,
} from "./diplome-modele";

/**
 * Le diplôme : l'image du club (`assets/diplomes/<niveau>.png`, pointillés effacés) sur laquelle on
 * écrit la date d'examen et le nom, en Cormorant Garamond (`assets/polices/`, licence OFL jointe).
 *
 * Tout le reste du texte est dans l'image — voir `diplome-modele.ts` pour les cadres. Le dessin passe
 * par `next/og` (Satori + Resvg, déjà livrés avec Next : aucune dépendance de plus). Les fichiers se
 * lisent depuis `process.cwd()`, la racine du projet, comme le préconise la documentation de Next.
 *
 * Le nom vient de la FICHE, jamais d'un formulaire : il passe par `nomImprimable` (la police n'a que
 * le latin) et `ajusterTexte` (il doit tenir entre les deux mots qui l'entourent).
 */

const DOSSIER = join(process.cwd(), "assets");

/*
 * Les fichiers se lisent une fois, mais SEULS LES SUCCÈS restent en mémoire : une promesse rejetée
 * (assets/ pas encore posé après un déploiement, fichier momentanément illisible) gardée dans le
 * cache ferait échouer chaque diplôme suivant, même fichier revenu, jusqu'au redémarrage du processus.
 */
let police: Promise<Buffer> | null = null;
const fonds = new Map<NiveauId, Promise<string>>();

function lirePolice(): Promise<Buffer> {
  if (!police) {
    const lecture = readFile(join(DOSSIER, "polices", "cormorant-garamond-latin-600-normal.woff"));
    police = lecture;
    lecture.catch(() => {
      if (police === lecture) police = null;
    });
  }
  return police;
}

function lireFond(niveau: NiveauId): Promise<string> {
  let fond = fonds.get(niveau);
  if (!fond) {
    const lecture = readFile(join(DOSSIER, "diplomes", `${niveau}.png`)).then(
      (b) => `data:image/png;base64,${b.toString("base64")}`,
    );
    fond = lecture;
    fonds.set(niveau, lecture);
    lecture.catch(() => {
      if (fonds.get(niveau) === lecture) fonds.delete(niveau);
    });
  }
  return fond;
}

function Texte({ cadre, texte, taille }: { cadre: Cadre; texte: string; taille: number }) {
  return (
    <div
      style={{
        position: "absolute",
        left: cadre.x,
        top: hautDuTexte(cadre.base, taille),
        width: cadre.largeur,
        height: taille,
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
        fontFamily: "Cormorant Garamond",
        fontWeight: 600,
        fontSize: taille,
        lineHeight: 1,
        color: "#000",
        whiteSpace: "nowrap",
      }}
    >
      {texte}
    </div>
  );
}

export interface EntreeDiplome {
  niveau: NiveauId;
  /** Le nom de la fiche : nettoyé ici. */
  nom: string;
  /** La date de l'examen, `YYYY-MM-DD`. */
  dateExamen: string;
}

/**
 * Le diplôme en PNG. Lève si un fichier manque, ou si rien du nom ne s'imprime (un diplôme sans
 * nom ne doit jamais partir : l'appelant refuse avant, avec sa phrase, et ceci est la ceinture).
 */
export async function dessinerDiplome(e: EntreeDiplome): Promise<Buffer> {
  const modele = MODELES_DIPLOME[e.niveau];
  if (nomImprimable(e.nom) === "") throw new Error("Aucune lettre du nom de la fiche ne peut s'imprimer.");
  const [fond, data] = await Promise.all([lireFond(e.niveau), lirePolice()]);

  const date = ajusterTexte(dateDuDiplome(e.dateExamen), modele.date.largeur, TAILLE_TEXTE);
  const nom = ajusterTexte(nomImprimable(e.nom), modele.nom.largeur, TAILLE_TEXTE);

  const image = new ImageResponse(
    (
      <div style={{ position: "relative", display: "flex", width: modele.largeur, height: modele.hauteur }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- rendu par Satori, pas par le navigateur */}
        <img src={fond} width={modele.largeur} height={modele.hauteur} alt="" style={{ position: "absolute", left: 0, top: 0 }} />
        <Texte cadre={modele.date} texte={date.texte} taille={date.taille} />
        <Texte cadre={modele.nom} texte={nom.texte} taille={nom.taille} />
      </div>
    ),
    {
      width: modele.largeur,
      height: modele.hauteur,
      fonts: [{ name: "Cormorant Garamond", data, weight: 600, style: "normal" }],
    },
  );
  return Buffer.from(await image.arrayBuffer());
}
