import { addDays, isoDayOfWeek, JOURS_SEMAINE, MOIS, type InstantIci } from "@/lib/dates";
import { COULEUR_ACCENT, borner, echapperMarkdown, listeBornee, mentionSalon } from "@/lib/discord/protocole";
import type { DiscordEmbed } from "@/lib/discord";
import { estRepos } from "@/lib/presences/core";
import { plage } from "./layout";
import type { DaySchedule, Occurrence } from "./core";

/**
 * Quand faut-il rappeler une séance, et que faut-il dire ?
 *
 * Module PUR : ni base, ni Next, ni réseau, ni secret. C'est ce qui rend
 * testable la seule chose difficile ici — le moment. Le reste (charger la
 * semaine, poster dans un salon) est trivial et vit dans la route.
 *
 * Il emprunte `mentionSalon`, `listeBornee` et l'accent de la charte à
 * `lib/discord/protocole.ts`, lui-même pur : deux façons d'écrire un renvoi de
 * salon, ou de couper une liste de noms, finiraient par ne plus être la même.
 *
 * LE RAPPEL EST DÛ LE JOUR MÊME, À 18 H. Les séances du club sont à 21 h : cela
 * laisse trois heures pour s'annoncer, ce qui suffit, alors qu'annoncer la
 * veille parle d'un cours dont personne ne se soucie encore.
 *
 * La règle exacte : le rappel part au 18 H QUI PRÉCÈDE LE PLUS PRÈS la séance.
 * Même jour pour un cours de 21 h, veille pour un cours de 15 h — on ne peut pas
 * rappeler à 18 h un cours qui a déjà commencé — et veille aussi pour une balade
 * de 0 h 30, ce qui correspond à la façon dont on la pense : c'est la nuit du
 * soir précédent.
 *
 * Formulée ainsi, la fenêtre n'est JAMAIS vide. La règle plus simple « minuit
 * si la séance est avant 18 h » l'aurait été pour une séance à 0 h 00 pile, qui
 * n'aurait alors jamais été annoncée, sans que rien ne le signale.
 *
 * Le moment se compare en heure de PARIS, jour et heure au mur. « 18 h » veut
 * dire 18 h ici, et l'écart avec UTC change deux fois par an : comparer des
 * instants absolus ferait partir le rappel à 19 h la moitié de l'année.
 *
 * Une FENÊTRE, et non un instant : la tâche planifiée ne tombe pas à la seconde
 * et peut avoir été interrompue. Le rappel reste dû jusqu'au début de la séance
 * — au-delà, il est trop tard et se taire vaut mieux que d'annoncer un cours
 * commencé.
 */

/**
 * Les deux choses qu'on rappelle.
 *
 * `seance` annonce un cours du jour. `rien` annonce qu'il n'y en a aucun — et
 * ce n'est pas un luxe : une journée vide ne se distingue pas, pour qui attend,
 * d'une journée qu'on a oublié d'annoncer. C'est le même choix que côté admin,
 * où « Rien ce jour-là » s'affiche au lieu de laisser une ligne manquante se
 * faire interpréter.
 */
export type TypeRappel = "seance" | "rien";

export const HEURE_DU_RAPPEL = "18:00";

/**
 * Un rappel à envoyer.
 *
 * `occurrence` manque pour un rappel « rien » : il n'y a justement pas de
 * séance à désigner. La clé d'unicité porte alors sur le JOUR.
 */
export interface RappelDu {
  cle: string;
  kind: TypeRappel;
  date: string;
  occurrence?: Occurrence;
}

/** Clé d'un envoi, telle qu'elle est stockée. */
export function cleDEnvoi(cle: string, kind: TypeRappel): string {
  return `${cle}|${kind}`;
}

/**
 * Clé d'un rappel « rien ce jour-là ».
 *
 * Une journée vide n'a pas d'`Occurrence.key` : on en fabrique une, de la même
 * forme que les autres, pour que l'unicité en base joue son rôle sans changer
 * la table. Les préfixes existants sont `slot-`, `extra-` et `event-`, donc
 * `jour-` ne peut entrer en collision avec aucun.
 */
export function cleDuJour(date: string): string {
  return `jour-${date}`;
}

function auMur(i: InstantIci): string {
  return `${i.date}T${i.heure}`;
}

/**
 * Titre propre à mettre en gras.
 *
 * Discord n'ouvre le gras que si le `**` fermant colle au texte : un titre
 * saisi avec une espace finale — « Dressage  » existe en base — produisait
 * `**Dressage **`, que le client affiche tel quel, astérisques comprises.
 */
function titre(o: Occurrence): string {
  return o.title.trim() || "Séance";
}

/**
 * Une séance qu'on annonce : ni annulée — le motif est affiché sur le site, le
 * répéter dans un rappel serait cruel et inutile —, ni « Repos ». Un Repos n'est
 * pas une activité (`estRepos`) : on ne peut pas s'y annoncer, et un Repos samedi à
 * 0 h produisait la veille un rappel @everyone complet (« Présences annoncées :
 * Personne », réactions, renvoi au panneau), sautait le « rien de prévu » du samedi
 * et se faisait nommer « prochaine séance ».
 */
function seAnnonce(o: Occurrence): boolean {
  return !o.cancelled && !estRepos(o);
}

/** La première séance annoncée APRÈS ce jour, dans les semaines chargées. */
export function prochaineSeance(jours: readonly DaySchedule[], apres: string): Occurrence | undefined {
  return jours
    .flatMap((j) => j.occurrences)
    .filter((o) => seAnnonce(o) && o.date > apres)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.key.localeCompare(b.key))[0];
}

/**
 * Les séances ANNULÉES d'un jour, à dire dans son message « rien de prévu » : un
 * Repos annulé n'est pas une séance annulée.
 */
export function annuleesDuJour(jours: readonly DaySchedule[], date: string): Occurrence[] {
  return (jours.find((j) => j.date === date)?.occurrences ?? []).filter((o) => o.cancelled && !estRepos(o));
}

/**
 * Les rappels à envoyer maintenant.
 *
 * `dejaEnvoyes` porte les clés de `cleDEnvoi` : c'est ce qui empêche le second
 * passage de la tâche planifiée de reposter. La garantie réelle est l'unicité
 * en base ; cet ensemble évite simplement de la solliciter pour rien.
 */
export function rappelsDus(
  maintenant: InstantIci,
  jours: DaySchedule[],
  dejaEnvoyes: ReadonlySet<string>,
  heureDuRappel: string = HEURE_DU_RAPPEL,
): RappelDu[] {
  const ici = auMur(maintenant);

  const seances = jours
    .flatMap((j) => j.occurrences)
    .filter(seAnnonce)
    .filter((o) => !dejaEnvoyes.has(cleDEnvoi(o.key, "seance")))
    .filter((o) => {
      // Le 18 h qui précède le plus près : le jour même si le cours est après,
      // la veille sinon. Jamais de fenêtre vide, quelle que soit l'heure.
      const jourOuverture = o.startTime > heureDuRappel ? o.date : addDays(o.date, -1);
      const ouverture = auMur({ date: jourOuverture, heure: heureDuRappel });
      const fermeture = auMur({ date: o.date, heure: o.startTime });
      return ici >= ouverture && ici < fermeture;
    })
    .map((o): RappelDu => ({ cle: o.key, kind: "seance", date: o.date, occurrence: o }));

  // Les journées sans aucune séance — un jour de Repos en est une.
  //
  // Même heure d'ouverture, et la fenêtre se ferme à la FIN de la journée : il
  // n'y a pas de début de cours pour la fermer, et « rien de prévu aujourd'hui »
  // n'a plus de sens une fois le jour passé.
  const vides = jours
    .filter((j) => !j.occurrences.some(seAnnonce))
    .filter((j) => !dejaEnvoyes.has(cleDEnvoi(cleDuJour(j.date), "rien")))
    .filter((j) => {
      const ouverture = auMur({ date: j.date, heure: heureDuRappel });
      const fermeture = auMur({ date: addDays(j.date, 1), heure: "00:00" });
      return ici >= ouverture && ici < fermeture;
    })
    .map((j): RappelDu => ({ cle: cleDuJour(j.date), kind: "rien", date: j.date }));

  // Ordre stable : plusieurs rappels peuvent devenir dus au même passage.
  return [...seances, ...vides].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.occurrence?.startTime ?? "").localeCompare(b.occurrence?.startTime ?? "") ||
      a.cle.localeCompare(b.cle),
  );
}

/** « mardi 15 septembre 2026 » : le jour de la semaine évite de compter sur un calendrier. */
function jourComplet(iso: string): string {
  const [a, m, j] = iso.split("-").map(Number);
  return `${JOURS_SEMAINE[isoDayOfWeek(iso) - 1]} ${j} ${MOIS[m - 1]} ${a}`;
}

/**
 * « demain », ou le nom du jour si le rappel part plus tôt que prévu.
 *
 * Dire « demain » quand c'est faux est pire que de nommer le jour : quelqu'un
 * qui lit un rappel en retard doit pouvoir savoir de quel cours on parle.
 */
function quand(dateSeance: string, aujourdHui: string): string {
  if (addDays(aujourdHui, 1) === dateSeance) return "demain";
  if (aujourdHui === dateSeance) return "aujourd'hui";
  return jourComplet(dateSeance);
}

/**
 * Ce qui est dit d'une présence annoncée dans le rappel : un nom, et rien d'autre.
 * Celui de la FICHE quand le compte est relié, le pseudo de l'annonce sinon — c'est
 * la route qui le choisit, ce module ne connaît pas les fiches.
 */
export interface PresentPourRappel {
  nom: string;
}

/**
 * Qui le rappel notifie : tout le serveur (`@everyone`, le choix du club — il y
 * avait trop de rôles à citer), un rôle précis, ou personne (`null`).
 */
export type Destinataires = "tous" | { role: string };

/**
 * Lit `DISCORD_MENTION_RAPPEL` : absente ou « everyone » = tout le serveur,
 * « aucune » = personne, un identifiant = ce rôle. Une valeur illisible ne notifie
 * PERSONNE : réveiller tout le serveur sur une faute de frappe serait pire que se
 * taire un soir.
 */
export function lireDestinataires(valeur: string | null | undefined): Destinataires | null {
  const v = (valeur ?? "").trim().toLowerCase().replace(/^@/, "");
  if (v === "" || v === "everyone" || v === "tous") return "tous";
  if (v === "aucune" || v === "personne" || v === "none") return null;
  if (/^\d{17,20}$/.test(v)) return { role: v };
  return null;
}

/** La mention, seule dans `content` : dans l'encadré, elle ne notifierait personne. */
export function texteDeMention(d: Destinataires | null | undefined): string | undefined {
  if (!d) return undefined;
  return d === "tous" ? "@everyone" : `<@&${d.role}>`;
}

/**
 * Ce que Discord a le droit de notifier : EXACTEMENT la mention voulue, rien d'autre.
 *
 * `parse: ["everyone"]` n'ouvre que `@everyone` et `@here` du `content` — qui ne
 * porte que notre mention : la description d'une séance vit dans l'encadré, où
 * aucune mention ne notifie jamais. Sans destinataire, `parse: []` : un
 * « @everyone » glissé n'importe où ne réveille personne.
 */
export function mentionsAutorisees(
  d: Destinataires | null | undefined,
): { parse: "everyone"[]; roles?: string[] } {
  if (!d) return { parse: [] };
  return d === "tous" ? { parse: ["everyone"] } : { parse: [], roles: [d.role] };
}

/**
 * Discord a-t-il VRAIMENT notifié ? Sans la permission « Mentionner @everyone »
 * (ou un rôle non mentionnable), le message part quand même, la mention s'affiche
 * en clair — et personne n'est prévenu, sans erreur. Le message créé le dit :
 * `mention_everyone`, `mention_roles`. Une réponse illisible ne prouve rien : dans
 * le doute, on ne crie pas au loup.
 */
export function mentionRetenue(
  d: Destinataires | null | undefined,
  cree: { mention_everyone?: unknown; mention_roles?: unknown } | null,
): boolean {
  if (!d || !cree) return true;
  if (d === "tous") return typeof cree.mention_everyone !== "boolean" || cree.mention_everyone;
  return !Array.isArray(cree.mention_roles) || cree.mention_roles.includes(d.role);
}

/** Ce qui varie d'un serveur Discord à l'autre, et vient donc de l'environnement. */
export interface ReglagesDuRappel {
  /** Qui est notifié, par une mention au-dessus de l'encadré. Absent = personne. */
  destinataires?: Destinataires | null;
  /** Salon où se trouve le panneau des présences (`DISCORD_SALON_ABSENCES`, nom historique). */
  salonPresences?: string | null;
  /** Adresse du site, pour rendre le titre cliquable. Vide = titre sans lien. */
  urlSite?: string | null;
}

/**
 * Un message Discord : la mention au-dessus, l'encadré en dessous.
 *
 * La séparation n'est pas esthétique. Une mention placée DANS un encadré
 * s'affiche mais ne notifie personne — c'est la règle de Discord. La mention
 * (`@everyone`) vit donc seule dans `content`, et tout le reste dans l'encadré ;
 * la déplacer dans l'encadré ferait taire le rappel sans qu'aucune erreur ne le
 * signale.
 *
 * Même forme que les notifications déjà envoyées par webhook (candidatures,
 * livre d'or) : un bot peut envoyer exactement le même encadré, il n'y a donc
 * pas de webhook à créer pour ce salon.
 */
export interface MessageDiscord {
  content?: string;
  embeds: DiscordEmbed[];
  /**
   * Réactions que le bot pose lui-même sous le message, dans cet ordre.
   * Décidées ici et non dans la route : c'est le message qui sait s'il pose une
   * question de présence.
   */
  reactions?: readonly string[];
}

/** Limites de Discord pour un encadré. Au-delà, l'API refuse le message entier. */
export const LIMITES = {
  titre: 256,
  description: 4096,
  nomChamp: 256,
  valeurChamp: 1024,
  total: 6000,
} as const;

/**
 * Les couleurs du liseré, tirées de la charte nacre / rose perle / doré — le même
 * accent que `--qp-rose-pearl` de `app/globals.css`. La couleur ne porte jamais
 * seule l'information : le titre dit aussi « séance », « rien de prévu » ou
 * « annulée », avec son emoji.
 */
export const COULEURS = {
  /** L'accent rose perle : une séance a lieu. */
  seance: COULEUR_ACCENT,
  /** Gris perle, discret (`--qp-grey`) : rien ce jour-là. */
  rien: 0x8a8580,
  /** Ambre, distinct de l'accent rose pour ne pas passer pour une séance : annulée. */
  annulee: 0xf5b13d,
} as const;

const PIED = "Queen Pearls — Emploi du temps";

/**
 * La question de présence, sous chaque rappel de séance.
 *
 * Seulement sous un rappel de séance : un soir sans cours ne demande la présence
 * de personne. Les formes « je viens » évitent d'accorder un participe à
 * quelqu'un dont on ne connaît pas le genre.
 */
export const PRESENCE = [
  { emoji: "✅", libelle: "je viens" },
  { emoji: "❌", libelle: "je ne viens pas" },
  { emoji: "❓", libelle: "je ne sais pas encore" },
] as const;

/**
 * La phrase est FABRIQUÉE depuis la liste des réactions, et non écrite à côté :
 * le bot pose exactement les emoji que la phrase annonce. Deux listes tenues
 * séparément finiraient par ne plus dire la même chose — une phrase qui promet
 * ❓ au-dessus d'un message où le bot n'a posé que ✅ et ❌.
 */
export const PHRASE_PRESENCE = `Réagissez à ce message : ${PRESENCE.map((p) => `${p.emoji} ${p.libelle}`).join(" · ")}`;

/**
 * Le renvoi vers le panneau des présences. Cliquable sous forme `<#id>` — dans la
 * VALEUR d'un champ, le seul endroit d'un encadré où il s'affiche en lien.
 */
function lienPanneau(salonPresences?: string | null): string {
  const ou = salonPresences ? mentionSalon(salonPresences) : "le salon des présences";
  return `Bouton « Mes présences » du panneau, dans ${ou} — ou l'espace membre du site.`;
}

/**
 * Le lien du titre, s'il y a une adresse de site.
 *
 * Omis plutôt que vide : Discord refuse le message entier quand `url` n'est pas
 * une adresse valide, et une chaîne vide n'en est pas une.
 */
function lienDuTitre(urlSite?: string | null): { url?: string } {
  const base = urlSite?.trim().replace(/\/+$/, "");
  return base ? { url: `${base}/emploi-du-temps` } : {};
}

/** Ce que Discord compte dans la limite des 6000 caractères d'un encadré. */
export function tailleEncadre(e: DiscordEmbed): number {
  return (
    e.title.length +
    (e.description?.length ?? 0) +
    (e.fields ?? []).reduce((n, f) => n + f.name.length + f.value.length, 0) +
    (e.footer?.text.length ?? 0)
  );
}

/** « Dimanche 13 septembre 2026 », avec sa majuscule, pour une ligne seule. */
function jourEnEntier(iso: string): string {
  const texte = jourComplet(iso);
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/**
 * Le message d'une journée sans séance.
 *
 * SANS MENTION DE RÔLE, et c'est un choix : notifier tout le monde chaque soir
 * pour annoncer qu'il ne se passe rien apprendrait à couper les notifications
 * du salon — ce qui ferait taire, du même coup, les rappels qui comptent.
 *
 * Il nomme la prochaine séance quand on la connaît : « rien ce soir » est une
 * information incomplète, « rien ce soir, mais demain à 21 h » en est une
 * complète.
 *
 * Et il distingue une journée VIDE d'une journée ANNULÉE. Les deux produisent
 * le même état — plus une seule séance à annoncer — mais pas la même nouvelle :
 * le motif de l'annulation est précisément ce qu'on veut lire.
 */
export function messageAucuneSeance(
  date: string,
  aujourdHui: string,
  options: {
    prochaine?: Occurrence;
    /** Les séances de ce jour-là qui ont été annulées, s'il y en avait. */
    annulees?: readonly Occurrence[];
    salonPresences?: string | null;
    urlSite?: string | null;
  } = {},
): MessageDiscord {
  const { prochaine, annulees = [], salonPresences, urlSite } = options;
  const annule = annulees.length > 0;

  const intitule = annule
    ? `🚫 ${annulees.length > 1 ? "Séances annulées" : "Séance annulée"} ${quand(date, aujourdHui)}`
    : `💤 Rien de prévu ${quand(date, aujourdHui)}`;

  // Les champs qui doivent TOUJOURS figurer, posés d'abord : la suite de la
  // semaine et le renvoi vers le salon.
  const finaux: NonNullable<DiscordEmbed["fields"]> = [];
  if (prochaine) {
    finaux.push({
      name: "Prochaine séance",
      value: borner(
        `**${titre(prochaine)}** ${quand(prochaine.date, aujourdHui)}, ${plage(prochaine)}`,
        LIMITES.valeurChamp,
      ),
    });
  }
  finaux.push({ name: "Vos présences de la semaine", value: lienPanneau(salonPresences) });

  const embed: DiscordEmbed = {
    title: borner(intitule, LIMITES.titre),
    description: jourEnEntier(date),
    color: annule ? COULEURS.annulee : COULEURS.rien,
    ...lienDuTitre(urlSite),
    fields: [...finaux],
    footer: { text: PIED },
  };

  // Les annulations prennent la place qui reste, dans la limite des 25 champs
  // ET des 6000 caractères. Borner chaque champ ne suffit pas : vingt
  // annulations le même jour dépassaient le total, et Discord refuse alors le
  // message entier. Celles qui ne tiennent pas sont comptées, pas tues.
  const place = 25 - finaux.length - 1;
  const annulations: NonNullable<DiscordEmbed["fields"]> = [];
  for (const o of annulees) {
    const champ = {
      name: borner(`${titre(o)} — ${plage(o)}`, LIMITES.nomChamp),
      value: borner(o.reason?.trim() || "Aucun motif précisé.", LIMITES.valeurChamp),
    };
    const essai = { ...embed, fields: [...annulations, champ, ...finaux] };
    if (annulations.length >= place || tailleEncadre(essai) > LIMITES.total - 100) break;
    annulations.push(champ);
  }

  const taies = annulees.length - annulations.length;
  if (taies > 0) {
    annulations.push({
      name: "…",
      value: `et ${taies} autre${taies > 1 ? "s" : ""} séance${taies > 1 ? "s" : ""} annulée${taies > 1 ? "s" : ""}.`,
    });
  }

  embed.fields = [...annulations, ...finaux];
  return { embeds: [embed] };
}

/**
 * Le rappel d'une séance.
 *
 * Les présences déjà annoncées sont listées : savoir qui vient est la première
 * chose qu'on veut lire à 18 h, et voir les autres annoncées pousse à s'annoncer.
 * « Personne pour l'instant » est dit aussi : un champ absent ne se distinguerait
 * pas d'un oubli.
 *
 * Le renvoi vers le panneau des présences est cliquable : sous forme `<#id>`, il
 * s'affiche comme un lien dans un champ d'encadré. Écrit en clair, il obligeait
 * à chercher le salon.
 */
export function messageDuRappel(
  o: Occurrence,
  aujourdHui: string,
  presents: readonly PresentPourRappel[] = [],
  reglages: ReglagesDuRappel = {},
): MessageDiscord {
  const { destinataires, salonPresences, urlSite } = reglages;

  // Triés et échappés ICI : le message ne dépend pas de l'ordre de la base, et un
  // pseudo « _Lyra_ » ne passe pas en italique.
  const noms = presents
    .map((p) => p.nom.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }))
    .map(echapperMarkdown);
  const nombre = presents.length;
  const pluriel = nombre > 1 ? "s" : "";

  const fields: NonNullable<DiscordEmbed["fields"]> = [
    nombre > 0
      ? {
          name: `✅ ${nombre} présente${pluriel} annoncée${pluriel}`,
          // Discord refuse une valeur de champ vide : des noms tous blancs (rien
          // ne l'interdit en base) disent au moins combien.
          value: listeBornee(noms, LIMITES.valeurChamp) || `${nombre} compte${pluriel} sans nom`,
        }
      : { name: "✅ Présences annoncées", value: "Personne pour l'instant." },
    { name: "Serez-vous là ?", value: PHRASE_PRESENCE },
    { name: "Pas encore annoncée ?", value: lienPanneau(salonPresences) },
  ];

  const embed: DiscordEmbed = {
    title: borner(`📅 ${titre(o)} — ${quand(o.date, aujourdHui)}, ${plage(o)}`, LIMITES.titre),
    color: COULEURS.seance,
    ...lienDuTitre(urlSite),
    fields,
    footer: { text: PIED },
  };

  // C'est la DESCRIPTION qu'on borne, et elle seule : tout le reste est court
  // et doit survivre. Elle reçoit ce qui reste, sous le plafond de 4096 d'une
  // description ET sous le total de 6000 de l'encadré — le formulaire d'admin
  // accepte 2000 caractères, mais rien ne garantit qu'il en restera ainsi.
  const description = o.description?.trim();
  if (description) {
    const place = Math.min(LIMITES.description, LIMITES.total - tailleEncadre(embed));
    const bornee = borner(description, place);
    if (bornee) embed.description = bornee;
  }

  return {
    ...(destinataires ? { content: texteDeMention(destinataires) } : {}),
    embeds: [embed],
    reactions: PRESENCE.map((p) => p.emoji),
  };
}
