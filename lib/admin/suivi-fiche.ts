import { estDepart, finDEssaiParDefaut } from "@/lib/presences/suivi";
import { niveauALEntree, normaliserNiveau } from "@/lib/niveaux";

/**
 * Les dates du suivi des présences sur une fiche (`lib/presences/suivi.ts`), à
 * l'enregistrement par `saveResource`. PUR (le jour est une donnée) : testé par
 * `npm run test:fiches`.
 *
 * - Une arrivée vide vaut aujourd'hui (jour de Paris) à la création d'une fiche
 *   ACTIVE, et quand une fiche INACTIVE en base devient active : sans elle, toutes
 *   les semaines passées seraient jugées, et la nouvelle venue arriverait avec des
 *   mois « sous le minimum ». La seconde règle vise le brouillon d'une candidature
 *   acceptée, qu'on relie puis qu'on coche « Actif » en le MODIFIANT. C'est le jour
 *   de l'ACTIVATION qui compte, jamais celui de l'acceptation ni de la création du
 *   brouillon : posée plus tôt (l'acceptation le faisait), l'arrivée restait au
 *   05/10 pour une fiche activée le 30/10, qui s'affichait « ✗ 2 semaines sous le
 *   minimum » et rendait cette règle inopérante (constaté en revue). Donc ni
 *   `setApplicationStatus` ni la création d'une fiche inactive ne posent d'arrivée.
 *   Une fiche déjà active dont on vide l'arrivée la garde vide (inconnue : aucune
 *   semaine n'est alors écartée).
 * - À ce même moment (création active, ou activation), une fin d'essai vide vaut
 *   l'arrivée + `DUREE_ESSAI_JOURS` − 1 jours (`finDEssaiParDefaut` : sept jours en comptant
 *   celui de l'arrivée), pour qui que ce soit : staff compris. Sauf si cet essai serait déjà
 *   fini (arrivée saisie ancienne). Une fiche
 *   déjà active dont on vide l'essai le garde vide : c'est le geste de VALIDATION, et c'est
 *   aussi comment on enregistre une fiche sans essai (la créer, puis vider la date).
 * - Le niveau (`lib/niveaux.ts`) : à ce même moment, une fiche de membre sans niveau devient
 *   « débutant » ; une valeur inconnue est ramenée à « non attribué ».
 * - Un départ inconnu est ramené à « aucun ». Une fiche avec un départ est forcée
 *   INACTIVE — c'est ce qui la retire du site, de l'espace membre et des présences —
 *   et datée d'aujourd'hui si rien n'est saisi. Sans départ, pas de date de départ :
 *   le champ, masqué, n'est d'ailleurs pas envoyé.
 * - Une fin d'essai antérieure à l'arrivée est refusée, en le disant.
 *
 * `etaitActive` : l'état de la fiche EN BASE avant l'enregistrement, `null` à la création.
 */
export function appliquerSuiviDeLaFiche(
  values: Record<string, unknown>,
  etaitActive: boolean | null,
  aujourdHui: string,
): void {
  if (estDepart(values.depart)) {
    values.isActive = false;
    if (values.departLe == null) values.departLe = aujourdHui;
  } else {
    values.depart = null;
    values.departLe = null;
  }

  // Après le départ, qui peut forcer la fiche inactive : une fiche qui part n'est pas activée,
  // et une fiche créée inactive (brouillon, archive) n'arrive nulle part avant son activation.
  const active = values.isActive === true;
  const creeeActive = etaitActive === null && active;
  const activee = etaitActive === false && active;
  const entre = creeeActive || activee;
  if (values.arriveeLe == null && entre) values.arriveeLe = aujourdHui;

  // Une personne qui entre commence par un essai : sans fin saisie, il dure DUREE_ESSAI_JOURS
  // à partir de son arrivée. Seulement s'il n'est pas déjà fini — une arrivée saisie à la main
  // pour une membre de longue date (fiche reprise d'avant) ne doit pas lui coller un essai
  // « terminé, à valider ou recaler ». Une fin d'essai saisie, même lointaine, est gardée.
  if (entre && values.essaiJusquAu == null && typeof values.arriveeLe === "string") {
    const fin = finDEssaiParDefaut(values.arriveeLe);
    if (fin !== null && fin >= aujourdHui) values.essaiJusquAu = fin;
  }

  // Le niveau : une valeur inconnue (formulaire trafiqué) vaut « non attribué ». Une fiche qui
  // ENTRE sans niveau commence débutante — sauf le staff, qui voit tout et n'est pas classé.
  // Une fiche déjà active garde un niveau vide vide : effacer le niveau est un geste voulu.
  if ("niveau" in values) {
    values.niveau = entre ? niveauALEntree(values.niveau, values.isStaff === true) : normaliserNiveau(values.niveau);
  }

  const arrivee = values.arriveeLe;
  const finEssai = values.essaiJusquAu;
  if (typeof arrivee === "string" && typeof finEssai === "string" && finEssai < arrivee) {
    throw new Error("La période d'essai finit avant l'arrivée : corrigez l'une des deux dates. Rien n'a été enregistré.");
  }
}
