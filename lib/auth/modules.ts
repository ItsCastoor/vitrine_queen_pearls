/**
 * Les modules de l'admin — source unique de vérité.
 *
 * Ce fichier est volontairement séparé de `permissions.ts` et n'importe rien :
 * ni `server-only`, ni `next/navigation`, ni la base. Un script Node
 * (`scripts/sync-permissions.ts`) doit pouvoir lire cette liste, et il ne le
 * pourrait pas depuis `permissions.ts`, que `server-only` rend inimportable
 * hors du serveur Next.
 *
 * Chaque clé doit avoir une ligne correspondante dans `role_permissions`, sans
 * quoi le module reste inaccessible même au Superadmin. Après tout ajout ici :
 * `npm run db:sync-permissions`.
 */
export const ALL_MODULES = [
  { key: "posts",              label: "Journal" },
  { key: "evenements",         label: "Événements" },
  { key: "emploi-du-temps",    label: "Emploi du temps" },
  // Clé historique : depuis octobre 2026 le module suit les PRÉSENCES. La clé ne
  // change pas — elle est inscrite dans `role_permissions` et dans les cookies.
  { key: "absences",           label: "Présences" },
  { key: "staff",              label: "Équipe" },
  { key: "galerie-categories", label: "Galerie · Catégories" },
  { key: "galerie-items",      label: "Galerie · Médias" },
  { key: "tenues",             label: "Tenues" },
  { key: "dictionnaire",       label: "Dictionnaire" },
  { key: "examens",            label: "Examens" },
  { key: "partenaires",        label: "Partenaires" },
  { key: "faq",                label: "FAQ" },
  { key: "hall-of-fame",       label: "Hall of Fame" },
  { key: "livre-or",           label: "Livre d'Or" },
  { key: "recrutement",        label: "Candidatures" },
  { key: "parametres",         label: "Paramètres" },
  { key: "membres",            label: "Membres admin" },
  { key: "roles",              label: "Rôles & permissions" },
] as const;

export type ModuleKey = (typeof ALL_MODULES)[number]["key"];
