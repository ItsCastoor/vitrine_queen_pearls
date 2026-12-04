import type { CategoryId } from "./categories";
import { addDays, isoDayOfWeek, toISODate, weekDates, weeksBetween } from "@/lib/dates";

/**
 * Résolution du programme : gabarits récurrents + exceptions datées.
 *
 * Module PUR — aucune dépendance à la base ni à Next. Tout y est testable en
 * isolation, et c'est voulu : la logique de récurrence est la partie du système
 * où une erreur passe inaperçue (un créneau qui s'affiche une semaine trop tôt
 * ne « plante » pas, il ment).
 *
 * Toutes les dates sont des chaînes « YYYY-MM-DD » et toute l'arithmétique se
 * fait en UTC. Passer par l'heure locale ferait basculer un jour entier au
 * changement d'heure, deux fois par an.
 */

export interface SlotInput {
  id: number;
  title: string;
  description: string | null;
  /** ISO 8601 : 1 = lundi … 7 = dimanche. */
  dayOfWeek: number;
  startTime: string;
  endTime: string | null;
  category: string;
  intervalWeeks: number;
  anchorDate: string | null;
  startsOn: string | null;
  endsOn: string | null;
  isActive: boolean;
  /** Qui prévenir dans Discord (voir `mentions.ts`). Vide = le réglage du site. */
  mentions?: string | null;
}

export interface OverrideInput {
  id: number;
  slotId: number | null;
  date: string;
  action: "cancel" | "replace" | "add";
  title: string | null;
  description: string | null;
  startTime: string | null;
  endTime: string | null;
  category: string | null;
  reason: string | null;
  /** Qui prévenir ce jour-là. Vide = le choix du créneau (ou le réglage du site pour un ajout). */
  mentions?: string | null;
}

export interface EventInput {
  id: number;
  slug: string;
  title: string;
  excerpt: string | null;
  /** Instant de début. Converti en date + heure locales du serveur. */
  startsAt: Date | null;
}

export interface Occurrence {
  /** Clé stable pour le rendu ET pour cibler l'occurrence côté admin. */
  key: string;
  kind: "slot" | "extra" | "event";
  slotId: number | null;
  overrideId: number | null;
  eventSlug: string | null;
  date: string;
  startTime: string;
  endTime: string | null;
  title: string;
  description: string | null;
  category: CategoryId | string;
  cancelled: boolean;
  reason: string | null;
  /** Vrai si une exception modifie cette occurrence. */
  modified: boolean;
  /** Qui prévenir dans Discord, déjà résolu (exception, puis créneau). Vide = le réglage du site. */
  mentions?: string | null;
}

export interface DaySchedule {
  date: string;
  /** ISO 8601 : 1 = lundi … 7 = dimanche. */
  dayOfWeek: number;
  occurrences: Occurrence[];
}

/* ─── Dates ───────────────────────────────────────────────────────── */

// L'arithmétique de dates vit dans `lib/dates.ts` : les absences s'en servent
// aussi, et deux copies finiraient par diverger. On la ré-exporte ici, où les
// appelants de l'emploi du temps ont l'habitude de la trouver.
export {
  toISODate,
  isoDayOfWeek,
  addDays,
  mondayOf,
  weekDates,
  estDateISO,
  lundiDemande,
  aujourdHuiIci,
} from "@/lib/dates";

/* ─── Récurrence ──────────────────────────────────────────────────────────── */

/**
 * Un créneau tombe-t-il ce jour-là ?
 *
 * L'intervalle se compte en semaines PLEINES depuis la semaine d'ancrage, pas
 * en jours : « une semaine sur deux » doit rester stable quel que soit le jour
 * consulté à l'intérieur de la semaine.
 */
export function slotOccursOn(slot: SlotInput, iso: string): boolean {
  if (!slot.isActive) return false;
  if (slot.dayOfWeek !== isoDayOfWeek(iso)) return false;
  if (slot.startsOn && iso < slot.startsOn) return false;
  if (slot.endsOn && iso > slot.endsOn) return false;

  const intervalle = intervalleEffectif(slot);
  if (intervalle === 1) return true;

  const ecart = weeksBetween((slot.anchorDate ?? slot.startsOn)!, iso);
  return ecart >= 0 && ecart % intervalle === 0;
}

/**
 * L'intervalle réellement appliqué par `slotOccursOn`, en semaines.
 *
 * Sans ancrage, un intervalle > 1 n'a pas de point de départ : on retombe sur la
 * première borne connue plutôt que d'inventer un décalage, et sans borne non
 * plus, le créneau revient CHAQUE semaine. Tout affichage de « une semaine sur
 * N » passe par ici : lire `intervalWeeks` brut annonçait « une semaine sur 2 »
 * au-dessus d'une grille qui montrait l'activité toutes les semaines.
 */
export function intervalleEffectif(slot: SlotInput): number {
  const intervalle = Math.max(1, Math.trunc(slot.intervalWeeks || 1));
  return intervalle > 1 && (slot.anchorDate ?? slot.startsOn) ? intervalle : 1;
}

export interface JourDuProgramme {
  /** ISO 8601 : 1 = lundi … 7 = dimanche. */
  dayOfWeek: number;
  creneaux: SlotInput[];
}

/**
 * Le programme récurrent tel qu'il se joue À PARTIR D'AUJOURD'HUI : sept jours,
 * du lundi au dimanche, chacun avec ses créneaux triés par heure — vide si rien
 * ne revient.
 *
 * Un créneau y figure s'il a une VRAIE séance à venir dans son cycle : le
 * prochain jour de sa semaine, aujourd'hui compris, ou l'un des N suivants pour
 * « une semaine sur N ». On interroge `slotOccursOn`, qui connaît déjà le repos,
 * les bornes et l'ancrage. Comparer les bornes brutes à la date du jour mentait
 * dans les deux sens autour d'un déplacement fait comme le veut AGENTS.md
 * (« Jusqu'au » sur l'ancien créneau + un nouveau créneau) : l'activité terminée
 * restait affichée jusqu'à sa date de fin, et la nouvelle était annoncée « Repos »
 * la veille de sa première séance.
 *
 * Les exceptions datées n'y entrent pas : elles décrivent une semaine, pas le
 * programme.
 */
export function programmeEnVigueur(slots: SlotInput[], aujourdHui: string): JourDuProgramme[] {
  const jour = isoDayOfWeek(aujourdHui);

  return Array.from({ length: 7 }, (_, i) => {
    const prochain = addDays(aujourdHui, (i + 1 - jour + 7) % 7);
    return {
      dayOfWeek: i + 1,
      creneaux: slots
        .filter(
          (s) =>
            s.dayOfWeek === i + 1 &&
            Array.from({ length: intervalleEffectif(s) }, (_, k) => addDays(prochain, 7 * k)).some(
              (date) => slotOccursOn(s, date),
            ),
        )
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    };
  });
}

/* ─── Résolution ──────────────────────────────────────────────────────────── */

function compareTime(a: string, b: string): number {
  return a.localeCompare(b);
}

/** « 21:00:00 » → « 21:00 », et tolère un horaire déjà court. */
function hhmm(valeur: string): string {
  return valeur.slice(0, 5);
}

function eventTime(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Construit le programme d'une semaine.
 *
 * Ordre de composition, et il compte :
 *  1. les créneaux récurrents qui tombent ce jour-là ;
 *  2. les exceptions qui les annulent ou les remplacent ;
 *  3. les ajouts ponctuels ;
 *  4. les événements du site, mêlés au reste comme demandé.
 */
export function resolveWeek(
  monday: string,
  slots: SlotInput[],
  overrides: OverrideInput[],
  events: EventInput[] = [],
): DaySchedule[] {
  const dates = weekDates(monday);

  // Index des exceptions par « slotId|date », pour éviter un balayage par créneau.
  const parCreneau = new Map<string, OverrideInput>();
  const ajouts: OverrideInput[] = [];
  for (const o of overrides) {
    if (o.slotId == null || o.action === "add") ajouts.push(o);
    else parCreneau.set(`${o.slotId}|${o.date}`, o);
  }

  const evenementsParDate = new Map<string, EventInput[]>();
  for (const e of events) {
    if (!e.startsAt) continue;
    const iso = jourDeLEvenement(e.startsAt);
    if (!evenementsParDate.has(iso)) evenementsParDate.set(iso, []);
    evenementsParDate.get(iso)!.push(e);
  }

  return dates.map((date) => {
    const occurrences: Occurrence[] = [];

    for (const slot of slots) {
      if (!slotOccursOn(slot, date)) continue;
      const ex = parCreneau.get(`${slot.id}|${date}`);

      occurrences.push({
        key: `slot-${slot.id}-${date}`,
        kind: "slot",
        slotId: slot.id,
        overrideId: ex?.id ?? null,
        eventSlug: null,
        date,
        startTime: hhmm(ex?.startTime ?? slot.startTime),
        endTime: ex?.endTime ?? slot.endTime ? hhmm((ex?.endTime ?? slot.endTime)!) : null,
        title: ex?.title ?? slot.title,
        description: ex?.description ?? slot.description,
        category: ex?.category ?? slot.category,
        cancelled: ex?.action === "cancel",
        reason: ex?.reason ?? null,
        modified: ex?.action === "replace",
        mentions: ex?.mentions ?? slot.mentions ?? null,
      });
    }

    for (const a of ajouts) {
      if (a.date !== date) continue;
      occurrences.push({
        key: `extra-${a.id}`,
        kind: "extra",
        slotId: null,
        overrideId: a.id,
        eventSlug: null,
        date,
        startTime: hhmm(a.startTime ?? "00:00"),
        endTime: a.endTime ? hhmm(a.endTime) : null,
        title: a.title ?? "Activité",
        description: a.description,
        category: a.category ?? "autre",
        cancelled: false,
        reason: null,
        modified: false,
        mentions: a.mentions ?? null,
      });
    }

    for (const e of evenementsParDate.get(date) ?? []) {
      occurrences.push({
        key: `event-${e.id}`,
        kind: "event",
        slotId: null,
        overrideId: null,
        eventSlug: e.slug,
        date,
        startTime: e.startsAt ? eventTime(e.startsAt) : "00:00",
        endTime: null,
        title: e.title,
        description: e.excerpt,
        category: "evenement",
        cancelled: false,
        reason: null,
        modified: false,
        mentions: null,
      });
    }

    occurrences.sort(
      (a, b) => compareTime(a.startTime, b.startTime) || a.title.localeCompare(b.title),
    );

    return { date, dayOfWeek: isoDayOfWeek(date), occurrences };
  });
}

/**
 * Fin effective d'une séance, en minutes depuis minuit.
 *
 * Sans horaire de fin, on réserve une heure. Une fin STRICTEMENT antérieure au
 * début signifie qu'on a passé minuit : on ajoute un jour, sans quoi la séance
 * aurait une durée négative — la carte se réduirait à rien et le couloir de la
 * grille se croirait libre, laissant une autre carte la recouvrir.
 *
 * Une fin ÉGALE au début vaut « durée nulle », et se traite donc comme une fin
 * absente : une heure réservée. C'est la lecture honnête de la saisie — personne
 * ne programme une séance de vingt-quatre heures en tapant deux fois la même
 * heure — et la borne stricte compte : avec `<=`, une activité « 00:00 – 00:00 »
 * étirait la grille sur les vingt-quatre heures de la journée.
 *
 * Ici plutôt que dans `layout.ts` parce que les bornes de la grille en ont
 * besoin aussi, et que `layout` dépend de ce module : la règle ne peut vivre
 * qu'en amont, sous peine d'être recopiée.
 */
export function finEnMinutes(startTime: string, endTime?: string | null): number {
  const enMinutes = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const debut = enMinutes(startTime);
  if (!endTime) return debut + 60;
  const fin = enMinutes(endTime);
  if (fin === debut) return debut + 60;
  return fin < debut ? fin + 1440 : fin;
}

/**
 * Bornes horaires de la grille.
 *
 * Calculées sur le contenu réel plutôt que figées de 0h à 24h : un club qui ne
 * joue qu'en soirée n'a aucune raison d'afficher vingt heures de vide. On garde
 * une heure de marge de part et d'autre pour que les cartes ne collent pas aux
 * bords.
 *
 * Les FINS comptent autant que les débuts. Ne regarder que les débuts tronque
 * une séance longue : un stage de 9h à 19h, seul de la semaine, tenait dans une
 * grille qui s'arrêtait à 11h. La hauteur d'une carte est le seul repère visuel
 * de durée — une grille trop courte la fait mentir.
 */
export function gridBounds(jours: DaySchedule[]): { start: number; end: number } {
  const toutes = jours.flatMap((j) => j.occurrences);
  const debuts = toutes
    .map((o) => Number(o.startTime.slice(0, 2)))
    .filter((h) => Number.isFinite(h));

  if (debuts.length === 0) return { start: 18, end: 23 };

  // Une fin à 22:30 doit faire afficher la ligne des 23h, d'où l'arrondi
  // supérieur. Une séance qui passe minuit dépasse 24 et vient buter sur la
  // borne : la grille va jusqu'à minuit, ce qui est tout ce qu'une colonne d'un
  // seul jour peut montrer.
  const fins = toutes
    .map((o) => Math.ceil(finEnMinutes(o.startTime, o.endTime) / 60))
    .filter((h) => Number.isFinite(h));

  return {
    start: Math.max(0, Math.min(...debuts) - 1),
    end: Math.min(24, Math.max(...debuts.map((h) => h + 2), ...fins)),
  };
}

/**
 * Le jour (« YYYY-MM-DD ») où un événement figure dans l'emploi du temps, d'après son
 * début. UNE seule règle : la grille range l'événement ce jour-là, et ses présences
 * (`presences.date`, clé `event-<id>`) doivent être rangées le même jour — sinon un
 * événement déplacé laissait ses présences dans l'ancienne semaine.
 */
export function jourDeLEvenement(startsAt: Date): string {
  return toISODate(new Date(startsAt.getTime() - startsAt.getTimezoneOffset() * 60_000));
}
