/**
 * Ordre d'affichage par glisser-déposer — la logique, sans DOM ni base.
 *
 * Module PUR : le composant client et l'action serveur s'en servent tous deux,
 * et `npm run test:ordre` le couvre seul.
 */

/** Déplace l'élément d'index `de` pour qu'il finisse à l'index `vers`. */
export function deplacer<T>(liste: readonly T[], de: number, vers: number): T[] {
  const copie = [...liste];
  if (de < 0 || de >= copie.length) return copie;
  const [element] = copie.splice(de, 1);
  copie.splice(Math.max(0, Math.min(vers, copie.length)), 0, element);
  return copie;
}

export interface Boite {
  haut: number;
  hauteur: number;
}

/**
 * Index où insérer la ligne tirée : le nombre des AUTRES lignes dont le milieu
 * est au-dessus du pointeur.
 *
 * Compter sur les autres lignes, et non chercher « la ligne sous le pointeur »,
 * est ce qui empêche le va-et-vient. Tirer une ligne courte sur une ligne haute
 * les échangeait, le pointeur se retrouvait alors dans la ligne haute remontée,
 * qui les rééchangeait, et ainsi de suite à chaque mouvement. Avec les milieux
 * des autres lignes, chaque disposition est stable tant que le pointeur ne
 * franchit pas un milieu : la bascule a son hystérésis naturelle.
 */
export function indexDInsertion(pointeurY: number, autres: readonly Boite[]): number {
  return autres.filter((b) => b.haut + b.hauteur / 2 < pointeurY).length;
}

export interface EtatGlisser {
  /** Index où la ligne tomberait si on la lâchait maintenant. */
  vers: number;
  /** L'ordre qui serait enregistré. */
  ordre: number[];
  /** Déplacement vertical de chaque AUTRE ligne pour ouvrir la place. */
  decalages: Record<number, number>;
  /** Déplacement vertical de la ligne tirée, bornée à la liste. */
  translation: number;
}

/**
 * Ce qu'affiche un glisser à un instant donné, sans toucher à l'ordre du DOM.
 *
 * La ligne tirée suit le pointeur (`translation`) et les autres s'écartent
 * (`decalages`) pour montrer la place où elle tomberait. Réordonner le DOM à
 * chaque franchissement faisait sauter les lignes d'un cran à l'autre : on ne
 * voyait pas où l'on était.
 *
 * `hauts` et `hauteurs` sont mesurés AVANT le glisser, dans l'ordre d'origine ;
 * `hautVoulu` est le haut que la ligne tirée aurait si elle suivait exactement le
 * pointeur. La place visée se calcule sur la liste privée de la ligne tirée,
 * avec son HAUT : c'est une fonction du seul pointeur, qui ne dépend pas de
 * l'affichage précédent — aucun va-et-vient possible.
 *
 * Le HAUT et pas le centre. Dans la liste tassée, la ligne suivante occupe déjà
 * la place de la ligne tirée : comparer le centre plaçait le seuil vers le bas à
 * 0 px (et même en deçà pour une ligne plus haute que sa voisine), mais à une
 * ligne entière vers le haut. Lâcher sans bouger ÉCHANGEAIT deux lignes. Avec le
 * haut, le seuil vaut la moitié de la voisine dans les deux sens, et une ligne
 * immobile reste à sa place quelles que soient les hauteurs.
 */
export function calculerGlisser(
  ids: readonly number[],
  hauts: readonly number[],
  hauteurs: readonly number[],
  de: number,
  hautVoulu: number,
): EtatGlisser {
  const base = hauts[0] ?? 0;
  const total = hauteurs.reduce((s, h) => s + h, 0);
  const hTiree = hauteurs[de] ?? 0;
  const haut = Math.min(Math.max(hautVoulu, base), base + total - hTiree);

  // La liste sans la ligne tirée, lignes accolées.
  const boites: Boite[] = [];
  let y = base;
  ids.forEach((_, i) => {
    if (i === de) return;
    boites.push({ haut: y, hauteur: hauteurs[i] });
    y += hauteurs[i];
  });
  const vers = indexDInsertion(haut, boites);

  const ordre = deplacer(ids, de, vers);
  const hauteurDe = new Map(ids.map((id, i) => [id, hauteurs[i]]));
  const hautDe = new Map(ids.map((id, i) => [id, hauts[i]]));
  const decalages: Record<number, number> = {};
  let position = base;
  for (const id of ordre) {
    if (id !== ids[de]) decalages[id] = position - (hautDe.get(id) ?? position);
    position += hauteurDe.get(id) ?? 0;
  }

  return { vers, ordre, decalages, translation: haut - (hauts[de] ?? 0) };
}

/**
 * La liste reçue désigne-t-elle exactement les lignes en base, chacune une fois ?
 *
 * L'ordre part d'une page chargée plus tôt : une ligne ajoutée ou supprimée
 * entre-temps ferait écrire un ordre partiel, où la ligne oubliée garderait un
 * rang qui en percute un autre.
 */
export function memesIdentifiants(recus: readonly number[], enBase: readonly number[]): boolean {
  if (recus.length !== enBase.length) return false;
  const attendus = new Set(enBase);
  const vus = new Set<number>();
  for (const id of recus) {
    if (!attendus.has(id) || vus.has(id)) return false;
    vus.add(id);
  }
  return true;
}

/** Identifiants reçus du navigateur : entiers positifs, sinon `null`. */
export function lireIdentifiants(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length > 10_000) return null;
  return v.every((x) => Number.isSafeInteger(x) && x > 0) ? (v as number[]) : null;
}
