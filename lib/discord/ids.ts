/**
 * Identifiant Discord : 17 à 20 chiffres, et toujours manipulé en CHAÎNE.
 *
 * Au-delà de 2^53, un nombre JavaScript arrondit en silence : stocké ou converti
 * en nombre, un identifiant désignerait parfois quelqu'un d'autre.
 */
export function estIdDiscord(v: unknown): v is string {
  return typeof v === "string" && /^\d{17,20}$/.test(v);
}
