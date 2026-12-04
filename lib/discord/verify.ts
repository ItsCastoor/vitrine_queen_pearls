import { createPublicKey, verify } from "node:crypto";

/**
 * Vérification de la signature Discord.
 *
 * C'est la serrure de la porte. L'endpoint d'interactions est une URL publique
 * qui écrit dans la base : sans cette vérification, n'importe qui pourrait y
 * annoncer des présences au nom de n'importe qui. Discord refuse d'ailleurs
 * d'enregistrer une URL qui ne rejette pas correctement une fausse signature —
 * il envoie exprès des requêtes mal signées pour le tester.
 *
 * Aucune dépendance : le module `crypto` de Node sait faire de l'Ed25519.
 */

/**
 * Enveloppe DER d'une clé publique Ed25519.
 *
 * Discord publie la clé en 32 octets bruts, mais `createPublicKey` attend une
 * structure SPKI. Ce préfixe constant de 12 octets est cette structure —
 * l'en-tête d'algorithme Ed25519 — et il ne varie jamais.
 */
const PREFIXE_SPKI = Buffer.from("302a300506032b6570032100", "hex");

const CLE_BRUTE = 32;

function clePublique(hex: string) {
  const brute = Buffer.from(hex, "hex");
  if (brute.length !== CLE_BRUTE) {
    throw new Error(
      `DISCORD_PUBLIC_KEY doit faire ${CLE_BRUTE} octets (64 caractères hexadécimaux), ${brute.length} reçus.`,
    );
  }
  return createPublicKey({
    key: Buffer.concat([PREFIXE_SPKI, brute]),
    format: "der",
    type: "spki",
  });
}

// La construction de la clé coûte peu, mais l'endpoint est appelé à chaque
// frappe d'interaction : on la garde.
let cache: { hex: string; cle: ReturnType<typeof createPublicKey> } | null = null;

/**
 * Vrai si le corps vient bien de Discord.
 *
 * `corpsBrut` doit être le texte EXACT reçu : la signature porte sur les
 * octets, et un aller-retour par JSON.parse puis JSON.stringify réordonne les
 * clés et change les espaces, donc invalide la signature.
 */
export function signatureValide(
  corpsBrut: string,
  signature: string | null,
  horodatage: string | null,
  clePubliqueHex: string,
): boolean {
  if (!signature || !horodatage || !clePubliqueHex) return false;
  if (!/^[0-9a-f]+$/i.test(signature) || signature.length !== 128) return false;

  try {
    if (!cache || cache.hex !== clePubliqueHex) {
      cache = { hex: clePubliqueHex, cle: clePublique(clePubliqueHex) };
    }
    return verify(
      null,
      Buffer.from(horodatage + corpsBrut),
      cache.cle,
      Buffer.from(signature, "hex"),
    );
  } catch {
    // Clé mal collée, signature tronquée, octets invalides : dans tous les cas
    // la requête est refusée. Une exception ici ne doit jamais devenir un 500,
    // qui dirait à un attaquant qu'il a trouvé quelque chose.
    return false;
  }
}
