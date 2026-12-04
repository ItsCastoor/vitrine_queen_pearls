import {
  addDays,
  estDateISO,
  isoDayOfWeek,
  libelleCourt,
  libelleJour,
  libelleSemaine,
  lundiDemande,
  mondayOf,
  parseISODate,
  JOUR_MS,
  type InstantIci,
} from "@/lib/dates";
import {
  PRESENCES_REQUISES,
  activitesDeLaSemaine,
  bilanSemaine,
  changementsPresences,
  commencee,
  estRepos,
  programmeDeLaSemaine,
  semaineDemandee,
  type Presence,
} from "@/lib/presences/core";
import { etatCompteur } from "@/lib/presences/compteur";
import { suiviDesSemaines } from "@/lib/presences/suivi";
import type { DaySchedule, Occurrence } from "@/lib/schedule/core";
import { DAY_SHORT, category } from "@/lib/schedule/categories";
import { plage } from "@/lib/schedule/layout";
import type { Validation } from "@/lib/types";
import {
  Bouton,
  Interaction,
  MAX_CONTENU,
  MAX_OPTIONS_MENU,
  aUnRole,
  auteur,
  borner,
  bouton,
  contenuBorne,
  echapperMarkdown,
  ligne,
  listeBornee,
  mentionSalon,
  menu,
  menuAffiche,
  message,
  messagePublic,
  option,
  remplacer,
  type InteractionRecue,
  type ReponseInteraction,
} from "./protocole";

/**
 * Le bot des présences : quelle interaction produit quelle réponse.
 *
 * Depuis octobre 2026, les membres n'annoncent plus leurs absences mais les
 * activités de l'emploi du temps où elles VIENNENT, au moins deux par semaine
 * (`lib/presences/core.ts` porte les règles, communes au site, au bot et à l'admin).
 *
 * Ses dépendances sont injectées — ni base, ni variables d'environnement, ni
 * réseau, ni horloge. C'est ce qui permet de tester les parcours complets, y
 * compris les refus de permission, sans Discord et sans MySQL
 * (`npm run test:discord`). La route ne fait que câbler.
 *
 * Parcours : bouton « Mes présences » du panneau → message éphémère de la
 * semaine, avec un menu à choix MULTIPLES (cocher = je viens, décocher = je ne
 * viens plus) et des boutons de semaine. Rien à taper.
 */

export interface Depot {
  /**
   * La semaine résolue, lue en STRICT (`getWeek(lundi, true)`) : le bot DÉCIDE et
   * ÉCRIT à partir d'elle. Un repli vide se lirait « aucune activité » — et le
   * menu retirerait alors des présences qui existent.
   */
  semaine(lundi: string): Promise<DaySchedule[]>;
  presencesDe(discordUserId: string, debut: string, fin: string): Promise<Presence[]>;
  /**
   * Les présences de TOUT LE MONDE sur la période (`presencesEntre`) : elles disent
   * quelles activités ont eu lieu avant de quitter le programme, ce dont dépend le
   * verdict d'une semaine passée (`suiviDesSemaines`). Le verdict ne doit pas
   * changer selon qui le regarde — avec les seules présences de la personne, une
   * semaine de 2 activités dont l'une est mise au repos APRÈS COUP basculait de
   * « jugée » à « non exigée » pour celle qui n'avait pas fait l'activité retirée.
   * LÈVE si la base ne répond pas, comme les autres lectures.
   */
  presencesDeTous(debut: string, fin: string): Promise<Presence[]>;
  appliquerChangements(
    qui: { discordUserId: string; discordUsername: string },
    ajouter: readonly Pick<Occurrence, "key" | "date">[],
    retirer: readonly string[],
  ): Promise<void>;
  presencesPour(occurrenceKey: string): Promise<Presence[]>;
  /** Le nom de la fiche de chaque compte Discord relié à une fiche. */
  nomsDesFiches(): Promise<ReadonlyMap<string, string>>;
  /**
   * La fiche ACTIVE qui porte ce compte : son arrivée et ses semaines excusées
   * (lundis entre `debut` et `fin`) — ce qu'il faut pour juger la semaine comme le
   * tableau de l'admin (`suiviDesSemaines`). Sans fiche active : `ficheActive` faux,
   * `null` et vide. LÈVE si la base ne répond pas, comme la semaine : un contexte vide
   * ferait dire « il en a manqué 2 » d'une semaine que l'encadrement a excusée.
   */
  contexteDuCompte(discordUserId: string, debut: string, fin: string): Promise<ContexteDuCompte>;
}

export interface ContexteDuCompte {
  /**
   * Le compte porte une fiche ACTIVE. Sans elle (compte jamais relié, fiche partie
   * ou désactivée), l'admin ne le juge JAMAIS — ni ✓ ni ✗ : le bot non plus.
   */
  ficheActive: boolean;
  arriveeLe: string | null;
  /** Les lundis excusés. */
  excusees: ReadonlySet<string>;
}

export interface Config {
  /** Qui peut s'annoncer à une activité. */
  rolesDeclarer: string[];
  /** Qui peut voir qui vient (`/presents`). */
  rolesLister: string[];
  /** Qui peut publier le panneau. À défaut, ceux qui peuvent lister. */
  rolesPanneau: string[];
  /** Salon où les commandes sont acceptées. Vide = partout. */
  salonAutorise: string | null;
  /**
   * L'instant vécu à Paris, injecté : « commencée » se juge au jour et à l'heure
   * au mur, et un test ne doit pas dépendre de l'heure à laquelle il tourne.
   */
  maintenant: InstantIci;
}

/* ─── Identifiants de composants ──────────────────────────────────────────── */

const ID_MIENNES = "pres:p:miennes";
/** `pres:sem:<lundi>:<p|c|s>` — le suffixe rend chaque bouton unique dans le message. */
const ID_SEMAINE = "pres:sem:";
/** `pres:choix:<lundi>` — le menu de la semaine. */
const ID_CHOIX = "pres:choix:";

/* ─── Textes ──────────────────────────────────────────────────────────────── */

/**
 * Le panneau : un message public, posté une fois par l'encadrement, qui sert de
 * mode d'emploi permanent.
 *
 * Les membres ne tapent aucune commande — ils cliquent. Le message étant public,
 * le bouton est visible de tous et c'est au CLIC que le rôle se vérifie. Chaque
 * réponse reste éphémère.
 */
const PANNEAU = `📅 **Présences — Queen Pearls**

Chaque semaine, du lundi au dimanche, annonce les activités de l'emploi du temps auxquelles tu viens. Le club en demande **au moins ${PRESENCES_REQUISES} par semaine**.

📅 **Mes présences** — les activités de la semaine : coche celles où tu viens, décoche celles où tu ne viens plus. Ton compteur se met à jour aussitôt, et les autres semaines sont à un clic.

Une activité commencée ne se change plus. Tu peux aussi annoncer tes présences depuis ton espace membre, sur le site.

_Ce que tu verras après avoir cliqué n'est visible que de toi._`;

const REFUS_DECLARER =
  "Tu n'as pas le rôle nécessaire pour t'annoncer à une activité. Rapproche-toi d'un responsable.";
const REFUS_LISTER = "Cette commande est réservée à l'encadrement.";
const REFUS_PANNEAU = "Seul l'encadrement peut publier le panneau des présences.";
const HORS_SERVEUR = "Cette commande ne fonctionne que sur le serveur de Queen Pearls.";

/**
 * Ce que dit le compteur d'un compte sans fiche ACTIVE, à la place de sa phrase. Le
 * tableau de l'admin ne le juge jamais : « il en a manqué 2 » ou « Encore 2 activités
 * à choisir » lui feraient une obligation que personne ne lui demande. Le « N/2 » et
 * la liste des activités restent, ils ne jugent pas.
 */
const SANS_FICHE = "Pas de fiche de membre active : semaine non jugée";

const EXEMPLE_JOUR = "12/10, 12/10/2026, 2026-10-12, aujourd'hui, demain ou hier";

/**
 * La réponse aux boutons, menus, formulaires et commandes d'AVANT (`abs:*`,
 * `/absences`, `/panneau-absences`) : l'ancien panneau reste posté dans le salon
 * tant que personne ne l'a supprimé, et ses boutons continuent d'appeler le bot.
 */
function ancien(salon: string | null): string {
  const ou = salon ? `, dans ${mentionSalon(salon)}` : "";
  return `Le club annonce maintenant ses présences : utilise le bouton « Mes présences » du nouveau panneau${ou}.`;
}

/* ─── Aiguillage ──────────────────────────────────────────────────────────── */

export async function traiter(
  i: InteractionRecue,
  depot: Depot,
  cfg: Config,
): Promise<ReponseInteraction> {
  const qui = auteur(i);
  if (!qui) return message("Impossible de t'identifier.");

  // Tout passe par les rôles du serveur : en message privé, `member` est absent
  // et aucune permission ne peut être vérifiée.
  if (!i.member) return message(HORS_SERVEUR);

  const peutDeclarer = aUnRole(i.member, cfg.rolesDeclarer);
  const peutLister = aUnRole(i.member, cfg.rolesLister);
  const aujourdHui = cfg.maintenant.date;

  if (i.type === Interaction.COMMANDE) {
    const nom = i.data?.name ?? "";

    // Avant le contrôle du salon : la commande ne reviendra pas, autant dire tout
    // de suite par quoi elle est remplacée.
    if (nom === "absences" || nom === "panneau-absences") return message(ancien(cfg.salonAutorise));

    // Uniquement à l'entrée : une fois le message éphémère ouvert, ses boutons et
    // son menu vivent dans le même salon. Les revérifier casserait un choix en
    // cours si le réglage changeait entre-temps.
    if (cfg.salonAutorise && i.channel_id !== cfg.salonAutorise) {
      return message(`Les commandes de présence ne s'utilisent que dans ${mentionSalon(cfg.salonAutorise)}.`);
    }

    switch (nom) {
      case "panneau-presences":
        return aUnRole(i.member, cfg.rolesPanneau.length ? cfg.rolesPanneau : cfg.rolesLister)
          ? messagePublic(PANNEAU, [ligne(bouton(ID_MIENNES, "Mes présences", Bouton.PRIMAIRE, "📅"))])
          : message(REFUS_PANNEAU);
      case "presences":
        return vueSemaine(qui, mondayOf(aujourdHui), depot, cfg, peutDeclarer, message);
      case "presents":
        return peutLister ? presentsDuJour(i, depot, cfg) : message(REFUS_LISTER);
      default:
        return message("Commande inconnue.");
    }
  }

  if (i.type === Interaction.COMPOSANT) {
    const id = i.data?.custom_id ?? "";

    // Un message NEUF, jamais une mise à jour : ces composants peuvent vivre sur
    // l'ancien panneau PUBLIC, qu'une mise à jour modifierait pour tout le salon.
    if (id.startsWith("abs:")) return message(ancien(cfg.salonAutorise));

    // Le bouton du panneau public : même règle, un message neuf et éphémère.
    // Sans condition de rôle : on peut toujours relire, et retirer, ce qu'on a
    // soi-même annoncé — seule une NOUVELLE présence exige le rôle.
    if (id === ID_MIENNES) {
      return vueSemaine(qui, mondayOf(aujourdHui), depot, cfg, peutDeclarer, message);
    }

    // Les boutons de semaine, dans le message éphémère : on le remplace.
    if (id.startsWith(ID_SEMAINE)) {
      const brut = id.slice(ID_SEMAINE.length).split(":")[0];
      const lundi = semaineDemandee(brut, aujourdHui);
      // Les boutons hors bornes sont grisés : une demande hors bornes ne vient que
      // d'un vieux message. On montre la semaine en cours, en le disant.
      const note =
        lundiDemande(brut) === lundi ? "" : "⚠️ Cette semaine est hors de portée : voici la semaine en cours.";
      return vueSemaine(qui, lundi, depot, cfg, peutDeclarer, remplacer, { note });
    }

    if (id.startsWith(ID_CHOIX)) {
      return enregistrerChoix(i, id, qui, depot, cfg, peutDeclarer);
    }

    return message("Action inconnue.");
  }

  if (i.type === Interaction.MODALE_SOUMISE) {
    // Le bot n'ouvre plus aucun formulaire : seul un ancien, resté ouvert, arrive ici.
    const id = i.data?.custom_id ?? "";
    return message(id.startsWith("abs:") ? ancien(cfg.salonAutorise) : "Formulaire inconnu.");
  }

  return message("Interaction non prise en charge.");
}

/* ─── Mes présences ───────────────────────────────────────────────────────── */

/** « Jeu 5 nov. » */
function jourCourt(date: string): string {
  return `${DAY_SHORT[isoDayOfWeek(date) - 1]} ${libelleCourt(date)}`;
}

/** « Jeu 5 nov. · 21h – 22h · Dressage » — de quoi reconnaître une activité d'un coup d'œil. */
function libelleActivite(o: Occurrence): string {
  return `${jourCourt(o.date)} · ${plage(o)} · ${titre(o)}`;
}

/** Titre propre : sans espace finale (le gras de Discord ne s'ouvrirait pas) ni mise en forme. */
function titre(o: Occurrence): string {
  return echapperMarkdown(borner(o.title.trim() || "Activité", 80));
}

/** Les activités qu'on peut encore changer, telles que le menu les propose. */
function modifiablesDe(activites: readonly Occurrence[], maintenant: InstantIci): Occurrence[] {
  return activites.filter((o) => !commencee(o, maintenant));
}

/**
 * Les lignes de la semaine, dans l'ordre du jour et de l'heure : les activités au
 * programme (jamais un « Repos », qu'on ne peut pas choisir), puis ce que la personne
 * a annoncé HORS d'elles, pour que la liste explique le compteur :
 * - une séance annulée ne compte plus — sans la ligne, le compteur baisserait sans
 *   explication ;
 * - une activité sortie du programme depuis l'annonce (créneau supprimé, déplacé,
 *   passé en « Repos ») compte encore si elle a eu lieu un jour passé (`PasseFige`),
 *   et ne compte pas sinon. `comptees` (le bilan) en décide : la liste dit la même
 *   chose que le chiffre.
 */
function lignesDeLaSemaine(
  jours: readonly DaySchedule[],
  activites: readonly Occurrence[],
  presences: readonly Presence[],
  comptees: ReadonlySet<string>,
  maintenant: InstantIci,
): string[] {
  const annoncees = new Set(presences.map((p) => p.occurrenceKey));
  const auProgramme = new Set(activites.map((o) => o.key));
  const occurrences = new Map(jours.flatMap((j) => j.occurrences).map((o) => [o.key, o]));
  const lignes: { date: string; heure: string; cle: string; texte: string }[] = [];

  for (const o of activites) {
    const verrou = commencee(o, maintenant) ? " 🔒" : "";
    const texte = `${annoncees.has(o.key) ? "✅" : "▫️"} ${libelleActivite(o)}${verrou}`;
    lignes.push({ date: o.date, heure: o.startTime, cle: o.key, texte });
  }

  for (const p of presences) {
    if (auProgramme.has(p.occurrenceKey)) continue;
    const o = occurrences.get(p.occurrenceKey);
    let texte: string;
    if (o?.cancelled) texte = `🚫 ~~${libelleActivite(o)}~~ — annulée, ne compte plus`;
    else {
      // Sans occurrence, il ne reste de l'activité que son jour : la présence le garde.
      const quoi = o ? libelleActivite(o) : `${jourCourt(p.date)} · activité`;
      texte = comptees.has(p.occurrenceKey)
        ? `✅ ${quoi} — retirée du programme depuis, compte toujours`
        : `🚫 ~~${quoi}~~ — retirée du programme, ne compte pas`;
    }
    lignes.push({ date: p.date, heure: o?.startTime ?? "", cle: p.occurrenceKey, texte });
  }

  return lignes
    .sort((a, b) => a.date.localeCompare(b.date) || a.heure.localeCompare(b.heure) || a.cle.localeCompare(b.cle))
    .map((l) => l.texte);
}

function navigation(lundi: string, aujourdHui: string) {
  const courant = mondayOf(aujourdHui);
  const precedente = addDays(lundi, -7);
  const suivante = addDays(lundi, 7);
  const atteignable = (l: string) => semaineDemandee(l, aujourdHui) === l;
  const boutons = [
    bouton(`${ID_SEMAINE}${precedente}:p`, "Semaine précédente", Bouton.SECONDAIRE, "⬅️", !atteignable(precedente)),
  ];
  if (lundi !== courant) {
    boutons.push(bouton(`${ID_SEMAINE}${courant}:c`, "Cette semaine", Bouton.SECONDAIRE, "📅"));
  }
  boutons.push(
    bouton(`${ID_SEMAINE}${suivante}:s`, "Semaine suivante", Bouton.SECONDAIRE, "➡️", !atteignable(suivante)),
  );
  return ligne(...boutons);
}

/**
 * La semaine d'une personne : compteur, activités, menu, navigation.
 *
 * `repondre` est décidé par l'appelant : `message` depuis le panneau public ou une
 * commande (un message neuf), `remplacer` depuis le message éphémère lui-même.
 * `jours`, `contexte` et `tous` évitent de relire ce que l'appelant vient de lire.
 */
async function vueSemaine(
  qui: { id: string; pseudo: string },
  lundi: string,
  depot: Depot,
  cfg: Config,
  peutDeclarer: boolean,
  repondre: (t: string, c?: unknown[]) => ReponseInteraction,
  extra: { note?: string; jours?: DaySchedule[]; contexte?: ContexteDuCompte; tous?: Presence[] } = {},
): Promise<ReponseInteraction> {
  const aujourdHui = cfg.maintenant.date;
  const fin = addDays(lundi, 6);
  const jours = extra.jours ?? (await depot.semaine(lundi));
  const [presences, contexte, presencesDeTous] = await Promise.all([
    depot.presencesDe(qui.id, lundi, fin),
    extra.contexte ?? depot.contexteDuCompte(qui.id, lundi, lundi),
    extra.tous ?? depot.presencesDeTous(lundi, fin),
  ]);

  const programme = programmeDeLaSemaine(jours);
  const { activites, annulees } = programme;
  // Passé figé : une présence faite un jour passé compte encore si son activité a
  // disparu du programme depuis (l'emploi du temps n'a pas d'historique).
  const bilan = bilanSemaine(activites, presences, { lundi, aujourdHui, annulees });
  // Le verdict du tableau de l'admin, pour ce compte et cette semaine — arrivée,
  // excuse, semaine de moins de 2 activités. Le bot avait le sien, et la même
  // semaine se lisait « non exigée » dans l'admin, « il en manquait 2 » ici.
  // `presencesDeTous` : les activités qui ont eu lieu avant de quitter le programme
  // comptent dans le nombre d'activités de la semaine, que tout le monde a fait ou non.
  const { statut } = suiviDesSemaines({
    lundis: [lundi],
    aujourdHui,
    arriveeLe: contexte.arriveeLe,
    excusees: contexte.excusees,
    programmes: new Map([[lundi, programme]]),
    presences,
    presencesDeTous,
  }).cases[0];
  const compteur = etatCompteur(activites, bilan, lundi, cfg.maintenant, statut);
  const annoncees = new Set(presences.map((p) => p.occurrenceKey));

  // Sans fiche active, aucun verdict : ni « il en a manqué », ni « Encore », ni coche.
  // La coche non plus pour une semaine non exigée (arrivée, excusée…), même remplie :
  // l'admin ne la montre pas, et le site non plus.
  const ficheActive = contexte.ficheActive;
  const coche = ficheActive && compteur.exigee && compteur.atteint;
  const note = extra.note ? `${extra.note}\n\n` : "";
  const entete =
    `${note}**Semaine ${libelleSemaine(lundi)} — ${compteur.compte}/${compteur.requis}**\n` +
    `${coche ? "✔️ " : ""}${ficheActive ? compteur.phrase : SANS_FICHE}.\n\n`;

  const lignes = lignesDeLaSemaine(jours, activites, presences, bilan.cles, cfg.maintenant);
  const nav = navigation(lundi, aujourdHui);

  // Rien à lister : le compteur l'a déjà dit (« Aucune activité au programme… »),
  // sauf sans fiche active, dont la phrase ne parle pas du programme.
  if (lignes.length === 0) {
    const rien = ficheActive ? "" : "\n\nIl n'y a aucune activité à choisir cette semaine.";
    return repondre(`${entete.trimEnd()}${rien}`, [nav]);
  }

  const modifiables = modifiablesDe(activites, cfg.maintenant);
  // Sans le rôle, on ne propose que ce qu'on peut retirer : ses propres présences.
  const proposables = peutDeclarer ? modifiables : modifiables.filter((o) => annoncees.has(o.key));
  const proposees = proposables.slice(0, MAX_OPTIONS_MENU);

  // La chaîne vide de tête : la liste se termine sans retour à la ligne.
  const pied: string[] = [""];
  // Deux cas à ne pas confondre : « tout a commencé » d'une semaine sans activité
  // était faux, et le serait plus encore d'une semaine à venir. Sans activité, la
  // légende des ✅ ▫️ 🔒 n'a rien à expliquer.
  if (activites.length === 0) {
    pied.push("", "Il n'y a aucune activité à choisir cette semaine.");
  } else {
    pied.push("", "_✅ tu viens · ▫️ pas choisie · 🔒 commencée, ne se change plus_");
    if (modifiables.length === 0) {
      pied.push("", "Toutes les activités de cette semaine ont commencé : il n'y a plus rien à changer.");
    } else if (!peutDeclarer) {
      pied.push(
        "",
        proposees.length > 0
          ? "Tu n'as pas le rôle nécessaire pour t'annoncer à une nouvelle activité : tu peux seulement retirer tes présences. Rapproche-toi d'un responsable."
          : REFUS_DECLARER,
      );
    }
  }
  if (proposables.length > MAX_OPTIONS_MENU) {
    pied.push(
      "",
      `_Le menu ne propose que les ${MAX_OPTIONS_MENU} premières activités : les suivantes se choisissent dans ton espace membre, sur le site._`,
    );
  }
  if (proposees.length > 0) {
    pied.push("", "Coche dans le menu les activités où tu viens, puis ferme-le pour enregistrer.");
  }

  const composants: unknown[] = [];
  if (proposees.length > 0) {
    composants.push(
      ligne(
        menu(
          `${ID_CHOIX}${lundi}`,
          "Choisis les activités où tu viens…",
          proposees.map((o) => ({
            label: `${jourCourt(o.date)} · ${plage(o)} · ${o.title.trim() || "Activité"}`,
            value: o.key,
            description: category(o.category).label,
            default: annoncees.has(o.key),
          })),
          { min: 0, max: proposees.length },
        ),
      ),
    );
  }
  composants.push(nav);

  // Borné : au-delà de 2000 caractères Discord refuse le message entier, et le
  // menu ne vit que dans ce message-là.
  return repondre(contenuBorne(entete, lignes, pied.join("\n")), composants);
}

/**
 * La validation du menu : Discord renvoie la liste COMPLÈTE de ce qui est coché.
 *
 * Tout se recalcule depuis la base au moment du choix — la semaine (en strict),
 * les présences, l'heure — et seules les activités que le menu PROPOSAIT et qui
 * sont encore modifiables peuvent bouger (`changementsPresences`). Ce qu'on n'a
 * pas pu appliquer est dit, jamais tu.
 *
 * Ne bouge que ce que la personne a CHANGÉ dans le menu, par rapport à ce qu'il
 * AFFICHAIT (`menuAffiche`) : cocher ce qui ne l'était pas, décocher ce qui l'était.
 * Une option non touchée garde l'état de la base. Comparé à la base, un menu resté
 * ouvert pendant qu'elle s'annonçait samedi sur le site (samedi décoché à
 * l'affichage) retirait samedi au premier dimanche coché — et, sans le rôle
 * « déclarer », réajoutait ce qu'elle avait retiré ailleurs, donc refusait tout.
 */
async function enregistrerChoix(
  i: InteractionRecue,
  id: string,
  qui: { id: string; pseudo: string },
  depot: Depot,
  cfg: Config,
  peutDeclarer: boolean,
): Promise<ReponseInteraction> {
  const brut = id.slice(ID_CHOIX.length);
  const lundi = lundiDemande(brut);
  if (!lundi || semaineDemandee(lundi, cfg.maintenant.date) !== lundi) {
    return remplacer(
      "Cette semaine n'est plus modifiable ici : rien n'a été enregistré. Rouvre « Mes présences » depuis le panneau.",
    );
  }

  const jours = await depot.semaine(lundi);
  const activites = activitesDeLaSemaine(jours);
  const modifiables = modifiablesDe(activites, cfg.maintenant);

  // Le menu tel qu'il était affiché : lu dans le message. À défaut (message absent,
  // menu introuvable), les 25 premières comparées à la base — c'est ce que
  // `vueSemaine` a affiché si rien n'a bougé entre-temps.
  const affiche = menuAffiche(i, id);
  const proposees = affiche
    ? modifiables.filter((o) => affiche.options.includes(o.key))
    : modifiables.slice(0, MAX_OPTIONS_MENU);
  const clesProposees = new Set(proposees.map((o) => o.key));

  const choisies = new Set((i.data?.values ?? []).filter((v): v is string => typeof v === "string"));
  const [actuelles, contexte, tous] = await Promise.all([
    depot.presencesDe(qui.id, lundi, addDays(lundi, 6)),
    // Lus AVANT d'écrire, pour la vue qui suit : une fiche ou des présences illisibles
    // font échouer le choix sans rien écrire, plutôt qu'après l'avoir enregistré.
    // Ce que l'écriture change (des activités pas encore commencées) ne touche pas
    // aux activités passées que `presencesDeTous` sert à compter.
    depot.contexteDuCompte(qui.id, lundi, lundi),
    depot.presencesDeTous(lundi, addDays(lundi, 6)),
  ]);
  const annoncees = new Set(actuelles.map((p) => p.occurrenceKey));

  // L'état voulu d'une activité : celui que la personne a donné en cochant ou en
  // décochant, ou `null` si elle n'y a pas touché.
  const voulu = (cle: string): boolean | null => {
    const avant = affiche ? affiche.cochees.has(cle) : annoncees.has(cle);
    return choisies.has(cle) !== avant ? choisies.has(cle) : null;
  };
  const voulues = proposees.filter((o) => voulu(o.key) ?? annoncees.has(o.key)).map((o) => o.key);
  const { ajouter, retirer } = changementsPresences(proposees, actuelles, voulues, cfg.maintenant);

  // Ce qui était au menu, ou coché, mais n'est plus modifiable (commencé entre-temps,
  // annulé, retiré du programme), que la personne a changé ET dont l'état voulu
  // diffère de l'état réel.
  const horsDePortee = [...new Set([...(affiche?.options ?? []), ...choisies])].filter((k) => !clesProposees.has(k));
  const nonAppliquees = horsDePortee.filter((k) => {
    const v = voulu(k);
    return v !== null && v !== annoncees.has(k);
  }).length;
  // Le menu montrait un état que la base n'a plus : on le dit, sinon la vue qui
  // revient (cochée d'après la base) semble avoir changé toute seule.
  const perime = affiche !== null && proposees.some((o) => affiche.cochees.has(o.key) !== annoncees.has(o.key));

  if (ajouter.length > 0 && !peutDeclarer) {
    // Tout ou rien : un retrait appliqué seul ferait croire le reste enregistré.
    return vueSemaine(qui, lundi, depot, cfg, peutDeclarer, remplacer, {
      jours,
      contexte,
      tous,
      note: `⛔ ${REFUS_DECLARER} Rien n'a été enregistré.`,
    });
  }

  await depot.appliquerChangements(
    { discordUserId: qui.id, discordUsername: qui.pseudo },
    ajouter,
    retirer,
  );

  const faits: string[] = [];
  if (ajouter.length > 0) faits.push(`${ajouter.length} ajoutée${ajouter.length > 1 ? "s" : ""}`);
  if (retirer.length > 0) faits.push(`${retirer.length} retirée${retirer.length > 1 ? "s" : ""}`);
  const notes = [
    faits.length > 0
      ? `✅ C'est noté : ${faits.join(", ")}.`
      : nonAppliquees > 0
        ? "Rien n'a été enregistré."
        : "Rien n'a changé : ta sélection était déjà enregistrée.",
  ];
  if (nonAppliquees > 0) {
    notes.push(
      nonAppliquees > 1
        ? `⚠️ ${nonAppliquees} activités n'ont pas pu changer : elles ont commencé ou ne sont plus au programme.`
        : "⚠️ 1 activité n'a pas pu changer : elle a commencé ou n'est plus au programme.",
    );
  }
  if (perime) {
    notes.push(
      "ℹ️ Ta semaine avait changé ailleurs (site ou autre message) depuis l'ouverture du menu : seules les activités que tu as cochées ou décochées ici ont bougé.",
    );
  }

  return vueSemaine(qui, lundi, depot, cfg, peutDeclarer, remplacer, { jours, contexte, tous, note: notes.join("\n") });
}

/* ─── /presents ───────────────────────────────────────────────────────────── */

/**
 * Lit le jour demandé à `/presents`. Discord n'a AUCUN sélecteur de date : on
 * accepte les formes françaises usuelles, jamais un format ISO exigé.
 *
 * Sans année, c'est l'année qui place le jour le plus PRÈS d'aujourd'hui : on
 * consulte aussi bien la séance d'hier que celle de la semaine prochaine, et
 * « 28/10 » le 30 octobre désigne avant-hier, pas l'an prochain.
 */
export function lireJour(saisie: string, aujourdHui: string): Validation<string> {
  const t = saisie.trim().toLowerCase().replace(/’/g, "'");
  if (!t) return { ok: false, erreur: "Jour manquant." };
  if (t === "aujourd'hui" || t === "aujourdhui") return { ok: true, valeur: aujourdHui };
  if (t === "demain") return { ok: true, valeur: addDays(aujourdHui, 1) };
  if (t === "hier") return { ok: true, valeur: addDays(aujourdHui, -1) };

  const ecrire = (a: number, m: number, j: number) =>
    `${String(a).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(j).padStart(2, "0")}`;
  const inexistant: Validation<string> = {
    ok: false,
    erreur: `Le ${borner(saisie.trim(), 40)} n'existe pas dans le calendrier.`,
  };

  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  const fr = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2}|\d{4}))?$/.exec(t);

  let candidats: string[];
  if (iso) {
    candidats = [ecrire(Number(iso[1]), Number(iso[2]), Number(iso[3]))];
  } else if (fr && fr[3] !== undefined) {
    const annee = fr[3].length === 2 ? 2000 + Number(fr[3]) : Number(fr[3]);
    candidats = [ecrire(annee, Number(fr[2]), Number(fr[1]))];
  } else if (fr) {
    const annee = Number(aujourdHui.slice(0, 4));
    const ecart = (jour: string) =>
      Math.abs(parseISODate(jour).getTime() - parseISODate(aujourdHui).getTime()) / JOUR_MS;
    candidats = [annee - 1, annee, annee + 1]
      .map((a) => ecrire(a, Number(fr[2]), Number(fr[1])))
      .filter(estDateISO)
      // À écart égal, l'avenir : on consulte plus souvent ce qui vient.
      .sort((x, y) => ecart(x) - ecart(y) || y.localeCompare(x));
    // Le 29 février existe, mais pas autour d'aujourd'hui : « n'existe pas dans le
    // calendrier » serait faux, et deviner une année à deux ans d'ici, hasardeux.
    if (candidats.length === 0 && Number(fr[1]) === 29 && Number(fr[2]) === 2) {
      return { ok: false, erreur: "Le 29 février ne tombe pas cette année : précise l'année, par exemple 29/02/2028." };
    }
  } else {
    return { ok: false, erreur: `« ${borner(saisie.trim(), 40)} » n'est pas une date.` };
  }

  const jour = candidats.find(estDateISO);
  return jour ? { ok: true, valeur: jour } : inexistant;
}

/**
 * Qui vient à chaque activité d'un jour — pour l'encadrement, en éphémère.
 *
 * Le nom est celui de la FICHE quand le compte est relié (les pseudos de ce serveur
 * changent et mentent), le pseudo de l'annonce sinon.
 */
async function presentsDuJour(i: InteractionRecue, depot: Depot, cfg: Config): Promise<ReponseInteraction> {
  const aujourdHui = cfg.maintenant.date;
  const saisieJour = option(i, "jour");
  let jour = aujourdHui;
  if (saisieJour) {
    const lu = lireJour(saisieJour, aujourdHui);
    if (!lu.ok) return message(`${lu.erreur}\n\nExemples acceptés : ${EXEMPLE_JOUR}.`);
    jour = lu.valeur;
  }

  // `lundiDemande` et non `mondayOf` : « 0000-01-01 » est une date valide dont la
  // semaine sort du calendrier, et `mondayOf` rendrait une chaîne illisible.
  const lundi = lundiDemande(jour);
  if (!lundi) return message("Ce jour est hors du calendrier.");

  const quand =
    jour === aujourdHui
      ? "aujourd'hui"
      : `le ${libelleJour(jour)}${jour.slice(0, 4) !== aujourdHui.slice(0, 4) ? ` ${jour.slice(0, 4)}` : ""}`;

  const jours = await depot.semaine(lundi);
  // Un « Repos » n'est pas une activité : « Repos — personne pour l'instant »
  // laissait croire qu'on pouvait s'y annoncer.
  const duJour = (jours.find((j) => j.date === jour)?.occurrences ?? [])
    .filter((o) => !estRepos(o))
    .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.key.localeCompare(b.key));
  if (duJour.length === 0) return message(`Aucune activité au programme ${quand}.`);

  const auProgramme = duJour.filter((o) => !o.cancelled);
  const [noms, listes] = await Promise.all([
    depot.nomsDesFiches(),
    Promise.all(auProgramme.map((o) => depot.presencesPour(o.key))),
  ]);
  const presentsPar = new Map(auProgramme.map((o, k) => [o.key, listes[k]]));

  const entete = `**Présences annoncées ${quand}**\n\n`;
  // Le budget se partage entre les activités : une liste trop longue ne doit pas
  // faire disparaître les activités qui suivent.
  const parActivite = Math.floor((MAX_CONTENU - entete.length - 100) / duJour.length);

  const lignes = duJour.map((o) => {
    const tete = `**${plage(o)} · ${titre(o)}**`;
    if (o.cancelled) return `🚫 ${tete} — annulée`;
    const presents = presentsPar.get(o.key) ?? [];
    if (presents.length === 0) return `▫️ ${tete} — personne pour l'instant`;
    // Triés AVANT d'être échappés : une barre oblique ajoutée ne doit pas déplacer un nom.
    const liste = presents
      .map((p) => noms.get(p.discordUserId) ?? p.discordUsername)
      .sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }))
      .map(echapperMarkdown);
    const debut = `✅ ${tete} — ${presents.length} : `;
    return `${debut}${listeBornee(liste, Math.max(20, parActivite - debut.length))}`;
  });

  return message(contenuBorne(entete, lignes));
}
