/**
 * Arithmétique de dates — chaînes « YYYY-MM-DD », calculs en UTC.
 *
 * Module PUR, sans dépendance : l'emploi du temps et les absences s'en servent
 * tous les deux, et une seconde copie finirait par diverger de la première.
 *
 * Pourquoi UTC partout : passer par l'heure locale fait basculer un jour entier
 * aux deux changements d'heure annuels. Une séance se retrouve alors la veille
 * ou le lendemain, sans erreur visible — elle ment, simplement.
 */

export const JOUR_MS = 86_400_000;

export function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function parseISODate(iso: string): Date {
  // Le suffixe force l'interprétation en UTC : sans lui, les moteurs récents
  // lisent « YYYY-MM-DD » en UTC mais « YYYY-MM-DDTHH:mm » en local, et la
  // comparaison entre les deux décale d'un jour selon le fuseau.
  return new Date(`${iso}T00:00:00Z`);
}

/** Jour de la semaine ISO : 1 = lundi … 7 = dimanche. */
export function isoDayOfWeek(iso: string): number {
  const jour = parseISODate(iso).getUTCDay();
  return jour === 0 ? 7 : jour;
}

export function addDays(iso: string, n: number): string {
  return toISODate(new Date(parseISODate(iso).getTime() + n * JOUR_MS));
}

/** Lundi de la semaine contenant cette date. */
export function mondayOf(iso: string): string {
  return addDays(iso, -(isoDayOfWeek(iso) - 1));
}

/** Les sept dates de la semaine, du lundi au dimanche. */
export function weekDates(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Nombre de semaines entières entre les lundis de deux dates. */
export function weeksBetween(fromISO: string, toISO: string): number {
  const delta = parseISODate(mondayOf(toISO)).getTime() - parseISODate(mondayOf(fromISO)).getTime();
  return Math.round(delta / (7 * JOUR_MS));
}

/** Nombre de jours d'un intervalle, bornes incluses. */
export function joursEntre(debutISO: string, finISO: string): number {
  const delta = parseISODate(finISO).getTime() - parseISODate(debutISO).getTime();
  return Math.round(delta / JOUR_MS) + 1;
}

/** Vrai si la date est une chaîne « YYYY-MM-DD » désignant un jour réel. */
export function estDateISO(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  // `new Date("2026-02-31T00:00:00Z")` ne lève pas : il glisse au 3 mars. On
  // vérifie donc que la date relue est bien celle qu'on a écrite.
  const d = parseISODate(v);
  return !Number.isNaN(d.getTime()) && toISODate(d) === v;
}

/**
 * Lundi de la semaine demandée, ou `null` si la demande n'en désigne aucune.
 *
 * `estDateISO` ne suffit pas, et c'est le piège : les bornes du calendrier se
 * franchissent en silence. Reculer d'une semaine depuis « 0000-01-01 » rend
 * « -000001-12 », et la semaine du « 9999-12-27 » finit en « +010000-01 » —
 * deux chaînes que rien ne sait plus relire, à partir d'entrées pourtant
 * valides. On vérifie donc la demande ET les deux bouts de la semaine obtenue.
 *
 * À utiliser pour tout paramètre de semaine venu d'une URL : sans elle, une
 * date impossible de bonne forme (« 2026-13-45 ») fait lever `mondayOf` et le
 * visiteur reçoit une page d'erreur au lieu du programme.
 */
export function lundiDemande(v: unknown): string | null {
  if (!estDateISO(v)) return null;
  const lundi = mondayOf(v);
  if (!estDateISO(lundi) || !estDateISO(addDays(lundi, 6))) return null;
  return lundi;
}

/** Le fuseau du club. Le site annonce ses horaires en heure de Paris. */
export const FUSEAU = "Europe/Paris";

/**
 * Le jour courant tel qu'on le vit ici, et non tel que le serveur le compte.
 *
 * `toISODate(new Date())` donne le jour en UTC. Entre minuit et 2 h du matin en
 * heure d'été, ce n'est pas le même jour qu'à Paris — et un lundi à 1 h 30 le
 * site servait par défaut la semaine écoulée, sans qu'aucun bouton ne signale
 * qu'on regardait le passé. Le bas de page promet pourtant « l'heure de Paris ».
 *
 * Les CALCULS restent en UTC, et c'est volontaire : c'est ce qui les rend
 * insensibles aux changements d'heure. Seule la question « quel jour
 * sommes-nous » a besoin d'un fuseau, parce que sa réponse en dépend.
 *
 * Passe par `formatToParts` plutôt que par un format de locale : l'ordre et les
 * séparateurs d'une locale ne sont pas garantis d'une version d'ICU à l'autre,
 * alors que les champs, eux, le sont.
 */
export function aujourdHuiIci(maintenant = new Date()): string {
  const champs = new Intl.DateTimeFormat("en-US", {
    timeZone: FUSEAU,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(maintenant);
  const lire = (type: string) => champs.find((c) => c.type === type)?.value ?? "";
  return `${lire("year")}-${lire("month")}-${lire("day")}`;
}

/** Un instant vécu ici : le jour, et l'heure au mur. */
export interface InstantIci {
  /** « YYYY-MM-DD » */
  date: string;
  /** « HH:MM », sur 24 heures */
  heure: string;
}

/**
 * L'instant courant dans le fuseau du club, jour ET heure.
 *
 * Nécessaire dès qu'on compare à une heure écrite au mur — « la veille à
 * 18 h » veut dire 18 h à Paris, pas 18 h UTC, et l'écart change deux fois par
 * an. Même précaution que pour `aujourdHuiIci` : on passe par `formatToParts`,
 * parce que l'ordre et les séparateurs d'une locale ne sont pas garantis,
 * alors que les champs le sont.
 *
 * `hourCycle: "h23"` n'est pas décoratif : sans lui, minuit se formate « 24 »
 * dans certaines locales, et « 24:30 » se compare mal à « 18:00 ».
 */
export function maintenantIci(maintenant = new Date()): InstantIci {
  const champs = new Intl.DateTimeFormat("en-US", {
    timeZone: FUSEAU,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(maintenant);
  const lire = (type: string) => champs.find((c) => c.type === type)?.value ?? "";
  return {
    date: `${lire("year")}-${lire("month")}-${lire("day")}`,
    heure: `${lire("hour")}:${lire("minute")}`,
  };
}

/* ─── Libellés en français ────────────────────────────────────────────────── */

export const MOIS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

const MOIS_COURTS = [
  "janv.", "févr.", "mars", "avr.", "mai", "juin",
  "juil.", "août", "sept.", "oct.", "nov.", "déc.",
];

export const JOURS_SEMAINE = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

/** « jeudi 1er octobre » — le jour de la semaine évite de compter sur un calendrier. */
export function libelleJour(iso: string): string {
  const [, m, j] = iso.split("-").map(Number);
  return `${JOURS_SEMAINE[isoDayOfWeek(iso) - 1]} ${j === 1 ? "1er" : j} ${MOIS[m - 1]}`;
}

/** « 12 sept. » — pour tenir dans un libellé de bouton. */
export function libelleCourt(iso: string): string {
  const [, m, j] = iso.split("-").map(Number);
  return `${j} ${MOIS_COURTS[m - 1]}`;
}

/** « du 2 au 8 novembre 2026 », « du 28 décembre 2026 au 3 janvier 2027 » — la semaine qui commence ce lundi. */
export function libelleSemaine(lundi: string): string {
  const dimanche = addDays(lundi, 6);
  const [a1, m1, j1] = lundi.split("-").map(Number);
  const [a2, m2, j2] = dimanche.split("-").map(Number);
  const premier = (j: number) => (j === 1 ? "1er" : String(j));
  if (a1 !== a2) return `du ${premier(j1)} ${MOIS[m1 - 1]} ${a1} au ${premier(j2)} ${MOIS[m2 - 1]} ${a2}`;
  if (m1 !== m2) return `du ${premier(j1)} ${MOIS[m1 - 1]} au ${premier(j2)} ${MOIS[m2 - 1]} ${a2}`;
  return `du ${premier(j1)} au ${premier(j2)} ${MOIS[m2 - 1]} ${a2}`;
}

