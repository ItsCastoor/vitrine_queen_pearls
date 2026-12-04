import {
  PRESENCES_REQUISES,
  activitesDeLaSemaine,
  activitesRetireesDuPasse,
  annuleesDeLaSemaine,
  bilanSemaine,
  changementsPresences,
  commencee,
  comptesParSemaine,
  semaineDemandee,
  semainesGlissantes,
  verifierBascule,
} from "@/lib/presences/core";
import { libelleSemaine } from "@/lib/dates";
import { DEPARTS, enEssai, estDepart, issueDeuxiemeChance, motDuStatut, semainesSansObligation, suiviDesSemaines, suiviMembre } from "@/lib/presences/suivi";
import { programmeDeLaSemaine } from "@/lib/presences/core";
import type { DaySchedule, Occurrence } from "@/lib/schedule/core";

/**
 * Tests des règles de présence. `npm run test:presences`.
 *
 * Sans base ni réseau. Ces règles servent au site, au bot et à l'admin : un
 * compteur faux dirait à quelqu'un qu'il a rempli son obligation sans l'avoir fait.
 */

let ko = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "OK   " : "ECHEC"}  ${label}${detail ? "  " + detail : ""}`);
  if (!ok) ko++;
};

function occ(p: Partial<Occurrence> & { key: string; date: string }): Occurrence {
  return {
    kind: "slot",
    slotId: 1,
    overrideId: null,
    eventSlug: null,
    startTime: "20:00",
    endTime: "21:00",
    title: "Dressage",
    description: null,
    category: "dressage",
    cancelled: false,
    reason: null,
    modified: false,
    ...p,
  };
}

// Semaine du lundi 2 au dimanche 8 novembre 2026.
const LUNDI = "2026-11-02";
const lun = occ({ key: "slot-1-2026-11-02", date: "2026-11-02", startTime: "20:00" });
const merMatin = occ({ key: "slot-2-2026-11-04", date: "2026-11-04", startTime: "10:00", title: "Saut" });
const merSoir = occ({ key: "extra-7", date: "2026-11-04", startTime: "21:00", kind: "extra", slotId: null, overrideId: 7 });
const jeuAnnulee = occ({ key: "slot-3-2026-11-05", date: "2026-11-05", cancelled: true });
const dim = occ({ key: "event-4", date: "2026-11-08", startTime: "18:00", kind: "event", slotId: null, eventSlug: "gala" });
const samRepos = occ({ key: "slot-9-2026-11-07", date: "2026-11-07", startTime: "00:00", title: "Repos", category: "repos" });

const semaine: DaySchedule[] = [
  { date: "2026-11-02", dayOfWeek: 1, occurrences: [lun] },
  { date: "2026-11-03", dayOfWeek: 2, occurrences: [] },
  { date: "2026-11-04", dayOfWeek: 3, occurrences: [merSoir, merMatin] },
  { date: "2026-11-05", dayOfWeek: 4, occurrences: [jeuAnnulee] },
  { date: "2026-11-06", dayOfWeek: 5, occurrences: [] },
  { date: "2026-11-07", dayOfWeek: 6, occurrences: [samRepos] },
  { date: "2026-11-08", dayOfWeek: 7, occurrences: [dim] },
];

console.log("Activités de la semaine");
{
  const a = activitesDeLaSemaine(semaine);
  check("les séances annulées ne sont pas proposées", !a.some((o) => o.cancelled) && a.length === 4);
  check("dans l'ordre du jour puis de l'heure", a.map((o) => o.key).join() === [lun, merMatin, merSoir, dim].map((o) => o.key).join());
  check("événements et activités ponctuelles comptent comme activités", a.some((o) => o.kind === "event") && a.some((o) => o.kind === "extra"));
  check("un jour de « Repos » n'est pas une activité", !a.some((o) => o.category === "repos"));
  check("on ne peut pas « venir » à un repos", !verifierBascule(a, samRepos.key, { date: "2026-11-01", heure: "12:00" }).ok);
}

console.log("Commencée ou non (heure de Paris)");
{
  check("veille : pas commencée", !commencee(merSoir, { date: "2026-11-03", heure: "23:59" }));
  check("le jour même, avant l'heure : pas commencée", !commencee(merSoir, { date: "2026-11-04", heure: "20:59" }));
  check("à l'heure pile : commencée", commencee(merSoir, { date: "2026-11-04", heure: "21:00" }));
  check("lendemain : commencée", commencee(merSoir, { date: "2026-11-05", heure: "00:00" }));
}

console.log("Bilan de la semaine");
{
  const a = activitesDeLaSemaine(semaine);
  check(`minimum : ${PRESENCES_REQUISES} par semaine`, PRESENCES_REQUISES === 2);
  const zero = bilanSemaine(a, []);
  check("aucune présence : 0/2, il en manque 2", zero.compte === 0 && !zero.atteint && zero.manquent === 2);
  const une = bilanSemaine(a, [{ occurrenceKey: lun.key }]);
  check("une présence : 1/2", une.compte === 1 && !une.atteint && une.manquent === 1);
  const deux = bilanSemaine(a, [{ occurrenceKey: lun.key }, { occurrenceKey: dim.key }]);
  check("deux présences : obligation remplie", deux.compte === 2 && deux.atteint && deux.manquent === 0);
  const annulee = bilanSemaine(a, [{ occurrenceKey: lun.key }, { occurrenceKey: jeuAnnulee.key }]);
  check("une présence sur une séance ANNULÉE ne compte pas", annulee.compte === 1 && !annulee.atteint);
  const autre = bilanSemaine(a, [{ occurrenceKey: "slot-1-2026-11-09" }, { occurrenceKey: lun.key }]);
  check("une présence d'une autre semaine ne compte pas", autre.compte === 1);
  const doublon = bilanSemaine(a, [{ occurrenceKey: lun.key }, { occurrenceKey: lun.key }]);
  check("la même activité deux fois ne compte qu'une", doublon.compte === 1);
  const trois = bilanSemaine(a, [{ occurrenceKey: lun.key }, { occurrenceKey: merMatin.key }, { occurrenceKey: dim.key }]);
  check("au-delà du minimum : compté, rien ne manque", trois.compte === 3 && trois.atteint && trois.manquent === 0);
}

console.log("Bascule depuis le site");
{
  const a = activitesDeLaSemaine(semaine);
  const avant = { date: "2026-11-01", heure: "12:00" };
  check("activité de la semaine, à venir : acceptée", verifierBascule(a, merSoir.key, avant).ok);
  check("clé inconnue : refusée", !verifierBascule(a, "slot-99-2026-11-02", avant).ok);
  check("séance annulée : refusée", !verifierBascule(a, jeuAnnulee.key, avant).ok);
  check("clé qui n'est pas une chaîne : refusée", !verifierBascule(a, 42, avant).ok && !verifierBascule(a, null, avant).ok);
  check("activité commencée : refusée", !verifierBascule(a, lun.key, { date: "2026-11-02", heure: "20:30" }).ok);
  check("clé héritée d'Object : refusée", !verifierBascule(a, "constructor", avant).ok && !verifierBascule(a, "__proto__", avant).ok);
}

console.log("Menu du bot : choix complet");
{
  const a = activitesDeLaSemaine(semaine);
  const mercrediMidi = { date: "2026-11-04", heure: "12:00" };
  // Lundi (commencé) et mercredi matin (commencé) sont déjà passés ; mercredi soir et dimanche restent.
  const actuelles = [{ occurrenceKey: lun.key }, { occurrenceKey: merSoir.key }];
  const c1 = changementsPresences(a, actuelles, [dim.key], mercrediMidi);
  check("ajoute ce qui est choisi et pas encore annoncé", c1.ajouter.map((o) => o.key).join() === dim.key);
  check("retire ce qui n'est plus choisi parmi les modifiables", c1.retirer.join() === merSoir.key);
  check("ne retire JAMAIS une présence sur une activité commencée", !c1.retirer.includes(lun.key));
  const c2 = changementsPresences(a, [], [merMatin.key, jeuAnnulee.key, "slot-99-x"], mercrediMidi);
  check("ignore les choix commencés, annulés ou inconnus", c2.ajouter.length === 0 && c2.retirer.length === 0);
  const c3 = changementsPresences(a, actuelles, [merSoir.key], mercrediMidi);
  check("un choix inchangé n'écrit rien", c3.ajouter.length === 0 && c3.retirer.length === 0);
}

console.log("Semaines");
{
  const auj = "2026-11-04";
  check("semaine courante par défaut", semaineDemandee(undefined, auj) === LUNDI);
  check("un jour quelconque ramène à son lundi", semaineDemandee("2026-11-12", auj) === "2026-11-09");
  check("forme juste, jour impossible : semaine courante", semaineDemandee("2026-13-45", auj) === LUNDI);
  check("trop loin dans le passé ou le futur : semaine courante",
        semaineDemandee("2020-01-06", auj) === LUNDI && semaineDemandee("2027-12-06", auj) === LUNDI);
  check("dans les bornes : acceptée", semaineDemandee("2026-12-21", auj) === "2026-12-21" && semaineDemandee("2026-06-01", auj) === "2026-06-01");
  const g = semainesGlissantes(auj, 3);
  check("semaines glissantes, la courante en dernier", g.join() === ["2026-10-19", "2026-10-26", LUNDI].join());
  check("libellé d'une semaine", libelleSemaine(LUNDI) === "du 2 au 8 novembre 2026", libelleSemaine(LUNDI));
  check("libellé à cheval sur deux mois et deux années",
        libelleSemaine("2026-11-30") === "du 30 novembre au 6 décembre 2026" &&
        libelleSemaine("2026-12-28") === "du 28 décembre 2026 au 3 janvier 2027");
  const parSemaine = new Map([[LUNDI, activitesDeLaSemaine(semaine)], ["2026-10-26", []]]);
  const comptes = comptesParSemaine(["2026-10-26", LUNDI], parSemaine, [{ occurrenceKey: lun.key }, { occurrenceKey: dim.key }]);
  check("comptes par semaine", comptes[0].compte === 0 && !comptes[0].atteint && comptes[1].compte === 2 && comptes[1].atteint);
}

console.log("Tableau de suivi");
{
  // Huit semaines, du 7 septembre au 26 octobre ; aujourd'hui = mercredi 28 octobre (semaine du 26).
  const lundis = ["2026-09-07", "2026-09-14", "2026-09-21", "2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"];
  const auj = "2026-10-28";
  const comptes = new Map([["2026-09-21", 1], ["2026-09-28", 3], ["2026-10-05", 1], ["2026-10-12", 2], ["2026-10-19", 0], ["2026-10-26", 1]]);
  const s = suiviMembre({ lundis, aujourdHui: auj, arriveeLe: "2026-09-23", excusees: new Set(["2026-10-19"]), comptes });
  const st = s.cases.map((c) => c.statut).join();
  check("avant l'arrivée, arrivée, jugées, excusée, en cours",
        st === "avant,avant,arrivee,jugee,jugee,jugee,excusee,en-cours", st);
  check("la semaine d'arrivée n'est pas exigée mais garde son chiffre", s.cases[2].compte === 1 && s.cases[2].atteint === null);
  check("semaine jugée réussie / manquée", s.cases[3].atteint === true && s.cases[4].atteint === false && s.cases[5].atteint === true);
  check("semaine excusée : ni exigée ni manquée", s.cases[6].atteint === null);
  check("semaine en cours : pas encore jugée", s.cases[7].atteint === null);
  check("total et attendu sur les semaines exigées (jugées + en cours)", s.total === 3 + 1 + 2 + 1 && s.attendu === 4 * 2, `${s.total}/${s.attendu}`);
  check("une seule semaine manquée", s.manquees === 1);
  const sansArrivee = suiviMembre({ lundis, aujourdHui: auj, arriveeLe: null, excusees: new Set(), comptes: new Map() });
  check("sans date d'arrivée : toutes les semaines passées sont jugées", sansArrivee.manquees === 7 && sansArrivee.cases[7].statut === "en-cours");
  const futur = suiviMembre({ lundis: ["2026-11-02"], aujourdHui: auj, arriveeLe: null, excusees: new Set(), comptes: new Map([["2026-11-02", 2]]) });
  check("semaine à venir : rien d'exigé, les présences annoncées s'affichent",
        futur.cases[0].statut === "a-venir" && futur.cases[0].compte === 2 && futur.attendu === 0);
  const arriveeLundi = suiviMembre({ lundis: ["2026-10-26"], aujourdHui: auj, arriveeLe: "2026-10-26", excusees: new Set(), comptes: new Map() });
  check("arrivée un lundi : cette semaine-là n'est pas exigée", arriveeLundi.cases[0].statut === "arrivee" && arriveeLundi.attendu === 0);

  check("deuxième chance réussie dès 2/2, même en cours de semaine", issueDeuxiemeChance("2026-10-26", auj, 2) === "reussie");
  check("deuxième chance en cours", issueDeuxiemeChance("2026-10-26", auj, 1) === "en-cours");
  check("deuxième chance à venir", issueDeuxiemeChance("2026-11-02", auj, 0) === "a-venir");
  check("deuxième chance échouée une fois la semaine finie", issueDeuxiemeChance("2026-10-19", auj, 1) === "echouee");

  check("en essai jusqu'au jour de fin inclus", enEssai("2026-10-28", auj) && !enEssai("2026-10-27", auj) && !enEssai(null, auj));
  check("départs connus", estDepart("quitte") && estDepart("recalee") && !estDepart("constructor") && !estDepart("") && DEPARTS.length === 2);
}

console.log("Passé figé (l'emploi du temps n'a pas d'historique)");
{
  // Semaine du 2 novembre, jugée le 10 : la personne est venue lundi et mercredi soir.
  const presences = [
    { occurrenceKey: lun.key, date: lun.date },
    { occurrenceKey: merSoir.key, date: merSoir.date },
  ];
  const plusTard = "2026-11-10";
  // Le créneau du lundi a été mis « au repos » depuis : il a disparu du programme recalculé.
  const sansLundi: DaySchedule[] = semaine.map((j) => ({ ...j, occurrences: j.occurrences.filter((o) => o.key !== lun.key) }));
  const activites = activitesDeLaSemaine(sansLundi);
  const passe = { lundi: LUNDI, aujourdHui: plusTard, annulees: annuleesDeLaSemaine(sansLundi) };
  check("sans contexte, la présence du lundi disparu ne compte plus (le défaut corrigé)", bilanSemaine(activites, presences).compte === 1);
  check("avec le passé figé, elle compte toujours : semaine réussie", bilanSemaine(activites, presences, passe).compte === 2 && bilanSemaine(activites, presences, passe).atteint);

  // Le lundi a été ANNULÉ (et non retiré) : là, la présence ne compte pas.
  const lundiAnnule: DaySchedule[] = semaine.map((j) => ({ ...j, occurrences: j.occurrences.map((o) => (o.key === lun.key ? { ...o, cancelled: true } : o)) }));
  const passeAnnule = { lundi: LUNDI, aujourdHui: plusTard, annulees: annuleesDeLaSemaine(lundiAnnule) };
  check("une séance ANNULÉE ne compte pas, même au passé", bilanSemaine(activitesDeLaSemaine(lundiAnnule), presences, passeAnnule).compte === 1);

  // Passée en « Repos » après coup : toujours dans le programme brut, pas annulée.
  const lundiRepos: DaySchedule[] = semaine.map((j) => ({ ...j, occurrences: j.occurrences.map((o) => (o.key === lun.key ? { ...o, category: "repos" } : o)) }));
  const passeRepos = { lundi: LUNDI, aujourdHui: plusTard, annulees: annuleesDeLaSemaine(lundiRepos) };
  check("passée en « Repos » après coup : la présence faite compte encore", bilanSemaine(activitesDeLaSemaine(lundiRepos), presences, passeRepos).compte === 2);

  // Le jour même ou plus tard : une activité disparue n'a pas eu lieu, rien ne compte.
  const pendant = { lundi: LUNDI, aujourdHui: "2026-11-02", annulees: new Set<string>() };
  check("une activité disparue AUJOURD'HUI ou à venir ne compte pas (mercredi, au programme, compte)", bilanSemaine(activites, presences, pendant).compte === 1);
  check("une présence d'une autre semaine ne compte jamais", bilanSemaine(activites, [{ occurrenceKey: "slot-1-2026-11-09", date: "2026-11-09" }], passe).compte === 0);
  check("sans date, une présence disparue ne compte pas (on ne devine pas)", bilanSemaine(activites, [{ occurrenceKey: lun.key }], passe).compte === 0);

  const parSemaine = new Map([[LUNDI, activites]]);
  const avecPasse = comptesParSemaine([LUNDI], parSemaine, presences, { aujourdHui: plusTard, annuleesParSemaine: new Map([[LUNDI, new Set<string>()]]) });
  check("comptes par semaine : le passé figé s'applique aussi", avecPasse[0].compte === 2 && avecPasse[0].atteint);
}

console.log("Semaines sans obligation");
{
  const lundis = ["2026-10-19", "2026-10-26"];
  const programmes = new Map([["2026-10-19", activitesDeLaSemaine(semaine)], ["2026-10-26", [lun]]]);
  const sans = semainesSansObligation(lundis, programmes);
  check("moins de 2 activités au programme : non exigée", sans.has("2026-10-26") && !sans.has("2026-10-19"));
  const s2 = suiviMembre({ lundis, aujourdHui: "2026-11-04", arriveeLe: null, excusees: new Set(), comptes: new Map(), sansObligation: sans });
  check("suivi : statut « sans-activite », ni exigée ni manquée", s2.cases[1].statut === "sans-activite" && s2.cases[1].atteint === null && s2.manquees === 1 && s2.attendu === 2);
  check("mots du statut pour le membre et le bot",
        motDuStatut("excusee")?.includes("excusée") === true && motDuStatut("arrivee")?.includes("arrivée") === true &&
        motDuStatut("sans-activite")?.includes("Moins de 2") === true && motDuStatut("jugee") === null && motDuStatut("en-cours") === null);
}

console.log("Une semaine a 2 activites dont une mise au repos apres coup : le verdict ne bouge pas");
{
  // Semaine du 2 novembre : lundi 20 h et mercredi 21 h, jugee le 10. Le mercredi est ensuite
  // passe en « Repos » : il n'y a plus qu'UNE activite au programme recalcule.
  const deux: DaySchedule[] = [
    { date: "2026-11-02", dayOfWeek: 1, occurrences: [lun] },
    { date: "2026-11-04", dayOfWeek: 3, occurrences: [merSoir] },
  ];
  const mercrediEnRepos: DaySchedule[] = deux.map((j) => ({ ...j, occurrences: j.occurrences.map((o) => (o.key === merSoir.key ? { ...o, category: "repos" } : o)) }));
  const base = { lundis: [LUNDI], aujourdHui: "2026-11-10", arriveeLe: null, excusees: new Set<string>() };
  const venue = [{ occurrenceKey: lun.key, date: lun.date }, { occurrenceKey: merSoir.key, date: merSoir.date }];
  const jamaisVenue: { occurrenceKey: string; date: string }[] = [];
  const tous = [...venue, { occurrenceKey: lun.key, date: lun.date }];
  const juge = (d: DaySchedule[], presences: typeof venue, presencesDeTous?: typeof venue) =>
    suiviDesSemaines({ ...base, programmes: new Map([[LUNDI, programmeDeLaSemaine(d)]]), presences, presencesDeTous }).cases[0];

  check("avant : la venue est ✓, la jamais venue ✗",
        juge(deux, venue).atteint === true && juge(deux, jamaisVenue).atteint === false);
  check("apres la mise au repos, la venue reste ✓ (ses 2 presences comptent encore)",
        juge(mercrediEnRepos, venue, tous).statut === "jugee" && juge(mercrediEnRepos, venue, tous).atteint === true);
  check("et la jamais venue reste ✗, pas « non exigee » (d'apres les presences de TOUT LE MONDE)",
        juge(mercrediEnRepos, jamaisVenue, tous).statut === "jugee" && juge(mercrediEnRepos, jamaisVenue, tous).atteint === false);
  check("sans les presences des autres, une seule activite resterait au programme : non exigee",
        juge(mercrediEnRepos, jamaisVenue).statut === "sans-activite");
  check("une activite ANNULEE depuis ne compte pas : la semaine devient non exigee",
        suiviDesSemaines({ ...base, programmes: new Map([[LUNDI, programmeDeLaSemaine(deux.map((j) => ({ ...j, occurrences: j.occurrences.map((o) => (o.key === merSoir.key ? { ...o, cancelled: true } : o)) })))]]), presences: jamaisVenue, presencesDeTous: tous }).cases[0].statut === "sans-activite");
  const prog = programmeDeLaSemaine(mercrediEnRepos);
  check("activitesRetireesDuPasse : la clef du mercredi, jour passe, hors programme et non annulee",
        [...activitesRetireesDuPasse(LUNDI, prog, tous, "2026-11-10")].join() === merSoir.key);
  check("activitesRetireesDuPasse : rien pour un jour qui n'est pas encore passe",
        activitesRetireesDuPasse(LUNDI, prog, tous, "2026-11-04").size === 0);
}

console.log("");
console.log(ko === 0 ? "=> TOUT PASSE" : `=> ${ko} ECHEC(S)`);
process.exit(ko === 0 ? 0 : 1);
