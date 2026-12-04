import { useId } from "react";
import {
  LIBELLE_TOUT_LE_MONDE,
  TOUT_LE_MONDE,
  destinatairesDuCours,
  libelleDestinataires,
  libelleRoleRetire,
  mentionsCochees,
  rolesRetires,
} from "@/lib/schedule/mentions";
import { destinatairesParDefaut, rolesMentionnables } from "@/lib/schedule/mentions-env";

/**
 * « Qui prévenir à 18 h » : les cases d'un cours, dans les formulaires du planning.
 *
 * Composant SERVEUR, sans JavaScript : les cases partagent le nom `mentions` et le
 * formulaire envoie toutes celles qui sont cochées (`formData.getAll`). Les rôles
 * viennent de l'environnement (`DISCORD_ROLES_MENTIONNABLES`), jamais du code.
 *
 * Rien de coché ne veut PAS dire « ne prévenir personne » : cela veut dire « ne rien
 * dire », et le texte sous les cases dit ce que cela donne aujourd'hui. `repli`
 * nomme le niveau du dessus (« le créneau récurrent » pour une modification d'une
 * semaine, « le réglage du site » ailleurs).
 *
 * Un rôle enregistré mais RETIRÉ de la liste reste affiché, coché : le cacher
 * ferait enregistrer « rien de coché » au premier enregistrement venu, et le cours,
 * silencieux jusque-là, retomberait sur le réglage du site (`@everyone` par défaut).
 * Décochée à la main, la case le retire pour de bon.
 */
export function ChoixMention({
  mentions,
  repli,
}: {
  /** La valeur enregistrée : « everyone », des identifiants séparés par des virgules, ou vide. */
  mentions?: string | null;
  /** Ce que « rien de coché » reprend : « du créneau récurrent » ou « du site ». */
  repli: "creneau" | "site";
}) {
  const aide = useId();
  const roles = rolesMentionnables();
  const cochees = new Set(mentionsCochees(mentions));
  const retires = rolesRetires(mentions, roles);
  const parDefaut = destinatairesParDefaut();

  const siteDit = libelleDestinataires(parDefaut, roles);
  const reprise =
    repli === "creneau"
      ? `Rien de coché : le choix du créneau récurrent — et, s'il n'en a aucun, le réglage du site, c'est-à-dire ${siteDit}.`
      : `Rien de coché : le réglage du site, c'est-à-dire ${siteDit}.`;

  return (
    <fieldset className="sm:col-span-2" aria-describedby={aide}>
      <legend className="mb-1 text-[11px] uppercase tracking-wider text-mist">
        Qui prévenir à 18 h
      </legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <label className="flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            name="mentions"
            value={TOUT_LE_MONDE}
            defaultChecked={cochees.has(TOUT_LE_MONDE)}
            className="accent-gold"
          />
          {LIBELLE_TOUT_LE_MONDE}
        </label>
        {roles.map((r) => (
          <label key={r.id} className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              name="mentions"
              value={r.id}
              defaultChecked={cochees.has(r.id)}
              className="accent-gold"
            />
            {r.nom}
          </label>
        ))}
        {retires.map((id) => (
          <label key={id} className="flex items-center gap-2 text-sm text-danger">
            <input type="checkbox" name="mentions" value={id} defaultChecked className="accent-gold" />
            {libelleRoleRetire(id)}
          </label>
        ))}
      </div>
      <p id={aide} className="mt-1 text-[11px] text-mist">
        {reprise} « Tout le monde » prévient déjà tous les rôles : le cocher dispense des autres.
        {roles.length === 0 &&
          " Aucun rôle n'est proposé : la liste se règle dans DISCORD_ROLES_MENTIONNABLES, côté serveur."}
      </p>
    </fieldset>
  );
}

/**
 * Ce qu'une séance prévient, en une phrase pour l'en-tête du panneau — sans ouvrir
 * le formulaire. Le même calcul que la route de rappel : ce qu'on lit ici est ce
 * qui partira. L'appelant ne l'affiche que pour une séance pas encore commencée.
 */
export function PrevientQui({ mentions }: { mentions?: string | null }) {
  const roles = rolesMentionnables();
  const d = destinatairesDuCours(mentions, destinatairesParDefaut(), roles);
  return <span className="text-mist">Rappel : {libelleDestinataires(d, roles)}</span>;
}
