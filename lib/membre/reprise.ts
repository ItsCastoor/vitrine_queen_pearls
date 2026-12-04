/**
 * Rejouer une transaction qu'InnoDB a sacrifiée pour défaire un interblocage.
 *
 * Module pur (`npm run test:espace`). La victime d'un interblocage (ER_LOCK_DEADLOCK,
 * 1213) est ANNULÉE en entier par le serveur : la rejouer est sûr, et c'est ce que
 * la documentation de MySQL demande. Sans reprise, la personne voyait la page
 * d'erreur générique, et sa saisie était perdue.
 *
 * Deux envois simultanés suffisent à en produire un : « supprimer puis insérer »
 * pose des verrous d'intervalle que deux transactions prennent ensemble, puis
 * chacune attend l'autre pour insérer.
 */

const ESSAIS = 3;

/** L'erreur, ou sa cause (Drizzle emballe parfois celle de mysql2), est-elle un interblocage ? */
export function estInterblocage(err: unknown): boolean {
  for (const candidat of [err, (err as { cause?: unknown } | null)?.cause]) {
    const e = candidat as { code?: unknown; errno?: unknown } | null | undefined;
    if (e && (e.code === "ER_LOCK_DEADLOCK" || e.errno === 1213)) return true;
  }
  return false;
}

/** Exécute `transaction`, et la rejoue (jusqu'à trois essais en tout) si elle a été sacrifiée. */
export async function avecReprise<T>(transaction: () => Promise<T>): Promise<T> {
  for (let essai = 1; ; essai++) {
    try {
      return await transaction();
    } catch (e) {
      if (essai >= ESSAIS || !estInterblocage(e)) throw e;
    }
  }
}
