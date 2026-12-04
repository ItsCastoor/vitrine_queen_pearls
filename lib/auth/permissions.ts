import "server-only";
import { redirect } from "next/navigation";
import { sessionAdmin } from "./session";
import { ALL_MODULES, type ModuleKey } from "./modules";

/**
 * Garde d'accès aux modules de l'admin.
 *
 * La liste des modules vit dans `modules.ts`, sans `server-only`, pour rester
 * lisible par les scripts. On la ré-exporte ici : les pages admin l'importent
 * historiquement depuis ce fichier, et rien ne justifie de les modifier toutes.
 */
export { ALL_MODULES };
export type { ModuleKey };

/**
 * Retourne true si la session courante a accès au module donné.
 *
 * Les permissions sont figées dans le cookie au moment de la connexion : une
 * permission accordée en base n'est vue qu'à la connexion suivante.
 */
export async function hasPermission(moduleKey: ModuleKey): Promise<boolean> {
  // Le compte est revérifié en base (`sessionAdmin`) : supprimé ou désactivé, plus aucun module.
  const session = await sessionAdmin();
  if (!session) return false;
  return session.permissions?.includes(moduleKey) ?? false;
}

/**
 * Redirige vers /admin si l'admin connecté n'a pas accès au module.
 * À appeler en tête des layouts et pages sensibles.
 */
export async function requirePermission(moduleKey: ModuleKey): Promise<void> {
  const ok = await hasPermission(moduleKey);
  if (!ok) redirect("/admin");
}
