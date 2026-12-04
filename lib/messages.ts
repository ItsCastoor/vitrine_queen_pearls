/**
 * Le message d'un code venu de l'URL (`?ok=…`, `?erreur=…`), ou `null`.
 *
 * `table[code]` seul ne suffit pas : `?ok=constructor` ou `?erreur=toString`
 * désignent des propriétés HÉRITÉES de tout objet, et rendaient une fonction là
 * où l'on attend une phrase. Seules les clés propres de la table comptent.
 */
export function messageDe<T>(table: Readonly<Record<string, T>>, code: string | null | undefined): T | null {
  return code && Object.hasOwn(table, code) ? table[code] : null;
}
