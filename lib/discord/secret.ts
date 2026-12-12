/**
 * Masque un secret (le jeton du bot) dans un texte destiné à un journal ou à un rapport.
 *
 * Un `fetch` dont l'en-tête est invalide lève un `TypeError` dont le MESSAGE cite la valeur de
 * l'en-tête : un jeton collé sur deux lignes dans l'éditeur de variables du panneau finissait en clair
 * dans le journal du serveur (reproduit en revue). Le secret est cherché tel quel, rogné, et sous sa
 * forme échappée (`\n` écrit en toutes lettres). Module PUR.
 */
export function sansSecret(texte: string, secret: string | null | undefined): string {
  if (!secret) return texte;
  const formes = new Set<string>([secret, secret.trim(), JSON.stringify(secret).slice(1, -1)]);
  let propre = texte;
  for (const forme of formes) {
    if (forme.length >= 4) propre = propre.split(forme).join("***");
  }
  return propre;
}

/** Le message d'une exception, sans le secret. */
export function messageSansSecret(err: unknown, secret: string | null | undefined): string {
  return sansSecret(err instanceof Error ? err.message : String(err), secret);
}
