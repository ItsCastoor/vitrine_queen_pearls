/** Le résultat d'une validation : la valeur propre, ou un message affichable tel quel. */
export type Validation<T> = { ok: true; valeur: T } | { ok: false; erreur: string };
