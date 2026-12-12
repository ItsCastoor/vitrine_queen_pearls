/**
 * Ce que les formulaires d'examen se renvoient, sans dépendance au serveur ni à la base : le client
 * l'importe, l'action aussi.
 *
 * React 19 remet un formulaire à zéro après CHAQUE action, et une action qui refuse en REDIRIGEANT
 * remonte la page entière : tout ce qui n'était pas enregistré — quarante appréciations cochées —
 * disparaît avec le refus (constaté en revue sur Next 16.2.6). Les refus qui tombent AVANT toute
 * écriture (date, note, base) reviennent donc comme un ÉTAT, avec la saisie, et le formulaire se
 * remonte dessus (`key={etat.essai}`) — le même principe que l'espace membre. Les refus qui tombent
 * APRÈS l'écriture des appréciations (« incomplet », « note-insuffisante ») redirigent : tout est
 * déjà en base, la page se relit dessus.
 */

import { lireAppreciation, type AppreciationId } from "./core";

/** La date la plus ancienne qu'un examen puisse porter : avant, c'est une faute de frappe (« 0026 »). */
export const DATE_EXAMEN_MIN = "2015-01-01";

/** Ce que l'action rend au formulaire : un code de refus (traduit par `messageDe`) et la saisie. */
export interface EtatExamen {
  erreur: string | null;
  /** Change à chaque refus : c'est la clé qui remonte le formulaire. */
  essai: number;
  saisie: Readonly<Record<string, string>> | null;
}

export const ETAT_INITIAL: EtatExamen = { erreur: null, essai: 0, saisie: null };

/** Les champs que les formulaires d'examen savent reprendre : rien d'autre ne revient au navigateur. */
const CHAMP_REPRIS = /^(?:note-\d{1,3}|date|evaluatrice|cheval|lieu|observations|note-manuelle|resultat|fiche|niveau|sans-grille)$/;
const LONGUEUR_MAX = 5000;

/** La saisie d'un formulaire, bornée, pour la renvoyer avec un refus. Ne garde que du texte. */
export function saisieDuFormulaire(formData: FormData): Record<string, string> {
  const saisie: Record<string, string> = {};
  for (const [cle, valeur] of formData.entries()) {
    if (typeof valeur !== "string" || !CHAMP_REPRIS.test(cle)) continue;
    // CRLF → LF avant de borner : le navigateur envoie deux caractères par retour à la ligne, le champ
    // (`maxLength`) et le serveur (`texteDe`) n'en comptent qu'un.
    saisie[cle] = Array.from(valeur.replace(/\r\n?/g, "\n")).slice(0, LONGUEUR_MAX).join("");
  }
  return saisie;
}

/** Le refus suivant : même saisie, un `essai` de plus (la clé qui remonte le formulaire). */
export function refusAvecSaisie(etat: EtatExamen, code: string, formData: FormData): EtatExamen {
  return { erreur: code, essai: etat.essai + 1, saisie: saisieDuFormulaire(formData) };
}

/**
 * Les appréciations d'un formulaire : `note-<numero>` (le numéro de la ligne dans la grille, voir
 * `grille.ts`). Une valeur qui n'est pas une appréciation connue — la case « décochée » envoie une chaîne
 * vide — vaut « non noté » : c'est ainsi qu'une case se décoche. Seuls les numéros de 1 à 999 passent, et
 * le serveur ne touche ensuite que les lignes DE L'EXAMEN : un numéro qui n'en désigne aucune est ignoré.
 */
export function lireNotes(formData: FormData): Map<number, AppreciationId | null> {
  const notes = new Map<number, AppreciationId | null>();
  for (const [cle, valeur] of formData.entries()) {
    const m = /^note-(\d{1,3})$/.exec(cle);
    if (!m || typeof valeur !== "string") continue;
    const numero = Number(m[1]);
    if (numero >= 1) notes.set(numero, lireAppreciation(valeur));
  }
  return notes;
}
