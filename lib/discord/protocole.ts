import { estIdDiscord } from "./ids";

/**
 * Constantes et formes du protocole d'interactions Discord.
 *
 * Module PUR : aucune dépendance, aucun secret, aucun accès réseau. Il donne un
 * nom aux nombres magiques de l'API — un `type: 9` au milieu d'un fichier ne
 * dit rien à personne six mois plus tard.
 *
 * Référence : les interactions arrivent en HTTP POST sur notre endpoint. Aucune
 * connexion permanente n'est nécessaire pour tout ce que fait ce bot.
 */

/** Ce que Discord nous envoie. */
export const Interaction = {
  PING: 1,
  COMMANDE: 2,
  COMPOSANT: 3,
  AUTOCOMPLETION: 4,
  /** Le bot n'ouvre plus de formulaire, mais un ancien peut encore être soumis. */
  MODALE_SOUMISE: 5,
} as const;

/** Ce qu'on lui répond. */
export const Reponse = {
  PONG: 1,
  MESSAGE: 4,
  MESSAGE_DIFFERE: 5,
  MISE_A_JOUR_DIFFEREE: 6,
  MISE_A_JOUR_MESSAGE: 7,
  AUTOCOMPLETION: 8,
  MODALE: 9,
} as const;

export const Composant = {
  LIGNE: 1,
  BOUTON: 2,
  MENU: 3,
} as const;

export const Bouton = {
  PRIMAIRE: 1,
  SECONDAIRE: 2,
  SUCCES: 3,
  DANGER: 4,
} as const;

/** Message visible de la seule personne qui a déclenché l'interaction. */
export const EPHEMERE = 1 << 6;

/**
 * L'accent de la charte (rose perle, `--qp-rose-pearl`) pour le liseré des encadrés que le bot poste.
 * UNE constante : le jour où la charte change, c'est la seule ligne à toucher.
 */
export const COULEUR_ACCENT = 0xe8b4bc;

/* ─── Limites dures de l'API ──────────────────────────────────────────────── */

/** Options d'un menu déroulant. Au-delà, Discord refuse le message entier. */
export const MAX_OPTIONS_MENU = 25;
/** Lignes de composants d'un message. */
export const MAX_LIGNES = 5;
/** Longueur d'un custom_id. On y encode nos identifiants, d'où la vigilance. */
export const MAX_CUSTOM_ID = 100;
/** Libellé, valeur et description d'une option de menu. */
export const MAX_TEXTE_OPTION = 100;
/**
 * Longueur du contenu d'un message.
 *
 * La plus traître des limites : Discord refuse le message ENTIER au-delà, et
 * comme notre endpoint a déjà répondu 200, rien n'apparaît dans les journaux.
 * L'utilisatrice voit « L'application n'a pas répondu » sans autre indice.
 */
export const MAX_CONTENU = 2000;

/**
 * Assemble une liste de lignes sans jamais dépasser la limite de contenu.
 *
 * Tronquer est préférable à échouer : une liste trop longue qui s'affiche
 * partiellement reste utilisable, là où un message refusé ne dit rien et laisse
 * l'utilisatrice sans recours — le menu des présences ne vit que dans ce
 * message-là.
 */
export function contenuBorne(entete: string, lignes: string[], pied = ""): string {
  // De quoi loger la mention des lignes ecartees, au pire des cas.
  const MARGE = 80;
  const budget = MAX_CONTENU - entete.length - pied.length - MARGE;

  const gardees: string[] = [];
  let total = 0;
  for (const l of lignes) {
    if (total + l.length + 1 > budget) break;
    gardees.push(l);
    total += l.length + 1;
  }

  const restant = lignes.length - gardees.length;
  const s = restant > 1 ? "s" : "";
  const coupe = restant > 0 ? `\n_… et ${restant} autre${s} non affichée${s}._` : "";

  // Dernier filet : un en-tête démesuré rendrait le budget négatif.
  return `${entete}${gardees.join("\n")}${coupe}${pied}`.slice(0, MAX_CONTENU);
}

/** Coupe un texte à `max` caractères, points de suspension compris. */
export function borner(texte: string, max: number): string {
  if (texte.length <= max) return texte;
  if (max <= 0) return "";
  return `${texte.slice(0, max - 1)}…`;
}

/**
 * Une liste de noms qui tient en `max` caractères.
 *
 * Coupée à la frontière d'un nom, jamais au milieu, et elle dit combien elle en
 * tait : « Marie, Julie … et 12 autres » plutôt qu'un nom tronqué qui ne désigne
 * plus personne. Sert au rappel du soir comme à `/presents`.
 */
export function listeBornee(noms: readonly string[], max: number): string {
  const tout = noms.join(", ");
  if (tout.length <= max) return tout;

  const suite = (restants: number) => ` … et ${restants} autre${restants > 1 ? "s" : ""}`;
  let garde = "";
  let pris = 0;
  for (const nom of noms) {
    const candidat = pris === 0 ? nom : `${garde}, ${nom}`;
    if (candidat.length + suite(noms.length - pris - 1).length > max) break;
    garde = candidat;
    pris++;
  }
  return borner(`${garde}${suite(noms.length - pris)}`.trim(), max);
}

/**
 * Neutralise la mise en forme Discord d'un texte saisi ailleurs (pseudo, titre
 * d'activité). Un pseudo « _Lyra_ » passait en italique, et un `**` dans un titre
 * ouvrait un gras qui avalait la suite de la ligne.
 *
 * `[ ] ( )` : un surnom « [Lyra](https://phish.example/login) » devenait un lien
 * MASQUÉ et cliquable dans le rappel posté avec @everyone. `< >` : `<@…>`, `<#…>`,
 * `<t:…>` s'affichaient en mention, en salon ou en date. Les mentions que le code
 * fabrique lui-même (`mentionSalon`) ne passent jamais par ici.
 *
 * En tête de ligne, `#`, `-#`, `>`, `-` et `1.` font un titre, un petit texte, une
 * citation ou une liste : le premier nom d'une liste, posé en tête d'une valeur de
 * champ, transformait TOUTE la liste. On les échappe là, et seulement là : un tiret
 * au milieu d'un nom n'a rien à craindre.
 */
export function echapperMarkdown(texte: string): string {
  return texte
    .replace(/[\\*_~`|[\]()<>]/g, "\\$&")
    .replace(/^([ \t]*)([#>-])/gm, "$1\\$2")
    .replace(/^([ \t]*\d+)\./gm, "$1\\.");
}

/* ─── Formes reçues ───────────────────────────────────────────────────────── */

export interface MembreDiscord {
  user?: { id: string; username: string; global_name?: string | null };
  nick?: string | null;
  roles?: string[];
}

export interface OptionCommande {
  name: string;
  type: number;
  value?: string | number | boolean;
}

export interface InteractionRecue {
  id: string;
  type: number;
  token: string;
  guild_id?: string;
  /** Salon d'ou part l'interaction. Absent en message prive. */
  channel_id?: string;
  member?: MembreDiscord;
  user?: { id: string; username: string; global_name?: string | null };
  /**
   * Le message d'origine, quand il y en a un : présent pour un clic de composant,
   * absent pour une commande slash. C'est le seul critère fiable pour savoir si
   * l'on a le droit de répondre en remplaçant : sans message, Discord renvoie
   * « Unknown Message ».
   *
   * Ses composants sont ceux que NOUS avons envoyés, relus tels que Discord les a
   * affichés : c'est ce qui dit quelles options un menu proposait au moment du choix,
   * et lesquelles il montrait cochées (`default`).
   */
  message?: {
    id: string;
    components?: {
      components?: { custom_id?: string; options?: { value?: unknown; default?: unknown }[] }[];
    }[];
  };
  data?: {
    name?: string;
    custom_id?: string;
    options?: OptionCommande[];
    values?: string[];
  };
}

/* ─── Formes envoyées ─────────────────────────────────────────────────────── */

export interface ReponseInteraction {
  type: number;
  data?: Record<string, unknown>;
}

/**
 * Aucune mention ne notifie depuis une réponse du bot : un pseudo ou un titre
 * d'activité qui contiendrait « @everyone » s'affiche, il ne réveille personne.
 */
const SANS_MENTION = { parse: [] as string[] };

/** Message éphémère simple — la réponse la plus fréquente de ce bot. */
export function message(contenu: string, composants?: unknown[]): ReponseInteraction {
  return {
    type: Reponse.MESSAGE,
    data: {
      content: contenu,
      flags: EPHEMERE,
      allowed_mentions: SANS_MENTION,
      ...(composants?.length ? { components: composants } : {}),
    },
  };
}

/**
 * Remplace le message existant plutôt que d'en empiler un nouveau.
 *
 * JAMAIS en réponse à un bouton du panneau : le panneau est public, et le
 * remplacer le modifierait pour tout le salon.
 */
export function remplacer(contenu: string, composants?: unknown[]): ReponseInteraction {
  return {
    type: Reponse.MISE_A_JOUR_MESSAGE,
    data: {
      content: contenu,
      flags: EPHEMERE,
      allowed_mentions: SANS_MENTION,
      components: composants ?? [],
    },
  };
}

export function ligne(...composants: unknown[]) {
  return { type: Composant.LIGNE, components: composants };
}

export interface OptionMenu {
  label: string;
  value: string;
  description?: string;
  emoji?: { name: string };
  /** Pré-cochée à l'ouverture : l'état enregistré, pour un menu à choix multiples. */
  default?: boolean;
}

/**
 * Un menu déroulant. `choix` en fait un menu à choix MULTIPLES : Discord renvoie
 * alors la liste complète de ce qui est coché, pas une bascule.
 *
 * Discord refuse un menu sans option, et un `max_values` supérieur au nombre
 * d'options : ne jamais l'appeler avec une liste vide.
 */
export function menu(
  customId: string,
  placeholder: string,
  options: OptionMenu[],
  choix?: { min: number; max: number },
) {
  const gardees = options.slice(0, MAX_OPTIONS_MENU).map((o) => ({
    ...o,
    label: borner(o.label, MAX_TEXTE_OPTION),
    ...(o.description ? { description: borner(o.description, MAX_TEXTE_OPTION) } : {}),
  }));
  return {
    type: Composant.MENU,
    custom_id: customId,
    placeholder: borner(placeholder, 150),
    options: gardees,
    ...(choix
      ? {
          min_values: Math.max(0, Math.min(choix.min, gardees.length)),
          max_values: Math.max(1, Math.min(choix.max, gardees.length)),
        }
      : {}),
  };
}

export function bouton(
  customId: string,
  label: string,
  style: number = Bouton.SECONDAIRE,
  emoji?: string,
  /** Grisé plutôt qu'absent : on voit qu'il existe, et qu'on est au bout. */
  desactive = false,
) {
  return {
    type: Composant.BOUTON,
    custom_id: customId,
    // Discord refuse un libellé de bouton au-delà de 80 caractères.
    label: label.slice(0, 80),
    style,
    ...(emoji ? { emoji: { name: emoji } } : {}),
    ...(desactive ? { disabled: true } : {}),
  };
}

/**
 * Message PUBLIC, visible de tout le salon et permanent.
 *
 * Réservé au panneau : tout le reste est éphémère, personne n'ayant à voir les
 * présences des autres depuis Discord. Les composants d'un message public
 * continuent de fonctionner indéfiniment — c'est ce qui permet de le poster une
 * fois et de l'oublier.
 */
export function messagePublic(contenu: string, composants?: unknown[]): ReponseInteraction {
  return {
    type: Reponse.MESSAGE,
    data: {
      content: contenu,
      allowed_mentions: SANS_MENTION,
      ...(composants?.length ? { components: composants } : {}),
    },
  };
}

/* ─── Lecture d'une interaction ───────────────────────────────────────────── */

/** L'identifiant Discord de la personne, qu'elle agisse en serveur ou en message privé. */
export function auteur(i: InteractionRecue): { id: string; pseudo: string } | null {
  const u = i.member?.user ?? i.user;
  if (!u?.id) return null;
  // Le surnom de serveur prime : c'est sous ce nom que les autres la connaissent.
  const pseudo = i.member?.nick || u.global_name || u.username || u.id;
  return { id: u.id, pseudo };
}

export function option(i: InteractionRecue, nom: string): string | null {
  const o = i.data?.options?.find((x) => x.name === nom);
  return o?.value === undefined ? null : String(o.value);
}

/** Un menu tel qu'il était AFFICHÉ au moment du choix. */
export interface MenuAffiche {
  /** Les valeurs qu'il proposait. */
  options: string[];
  /** Celles qu'il montrait cochées (`default`, tel que nous l'avions envoyé). */
  cochees: Set<string>;
}

/**
 * Le menu `customId` du message d'origine, tel qu'il était affiché, ou `null` si on
 * ne le trouve pas (message absent, menu introuvable). Lu par son identifiant, et
 * lui seul : un message qui porterait plusieurs menus ne mélange pas leurs options.
 *
 * Discord ne renvoie que ce qui est coché. Pour savoir ce que la personne a
 * DÉCOCHÉ, il faut savoir ce qui était proposé : sans cela, une activité absente
 * du menu (la 26e de la semaine) passerait pour décochée et serait retirée. Et pour
 * savoir ce qu'elle a CHANGÉ, il faut savoir ce que le menu montrait : un menu resté
 * ouvert pendant qu'elle s'annonçait ailleurs (site, autre message) ne connaît pas
 * cette présence, et la comparer à la base la retirait sans qu'elle l'ait décochée.
 *
 * Seul `default: true` vaut coché : un `default` faux peut revenir omis.
 */
export function menuAffiche(i: InteractionRecue, customId: string): MenuAffiche | null {
  for (const rangee of i.message?.components ?? []) {
    for (const c of rangee.components ?? []) {
      if (c.custom_id === customId && Array.isArray(c.options)) {
        const lisibles = c.options.filter((o): o is { value: string; default?: unknown } => typeof o.value === "string");
        return {
          options: lisibles.map((o) => o.value),
          cochees: new Set(lisibles.filter((o) => o.default === true).map((o) => o.value)),
        };
      }
    }
  }
  return null;
}

/** Vrai si le membre porte au moins un des rôles attendus. */
export function aUnRole(membre: MembreDiscord | undefined, rolesAutorises: string[]): boolean {
  if (!rolesAutorises.length) return false;
  const siens = membre?.roles ?? [];
  return siens.some((r) => rolesAutorises.includes(r));
}

/** Mention cliquable d'un salon : Discord la rend en lien vers celui-ci. */
export function mentionSalon(id: string): string {
  return `<#${id}>`;
}

/** Lit une liste d'identifiants de rôles séparés par des virgules. */
export function listeRoles(valeur: string | undefined): string[] {
  return (valeur ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(estIdDiscord);
}
