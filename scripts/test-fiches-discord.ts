import {
  distance,
  liensAEcrire,
  lireFormulaireLiens,
  normaliser,
  partieNom,
  rapprocher,
  ressemblance,
  type CompteDiscord,
} from "@/lib/membre/rapprochement";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  blocVoisin,
  bilansDeLaSemaine,
  debutDuTableau,
  debutParDefaut,
  departs,
  fichesEnEssai,
  lignesDuSuivi,
  lignesDuTableau,
  phraseHorsProgramme,
  presencesParCompte,
  presencesPendantEssai,
  progressionChance,
  semainesDeLEssai,
} from "@/app/admin/(panel)/presences/calculs";
import { TableauEssais } from "@/app/admin/(panel)/presences/PetitsTableaux";
import { appliquerSuiviDeLaFiche } from "@/lib/admin/suivi-fiche";
import { addDays } from "@/lib/dates";
import { programmeDeLaSemaine, type Presence, type ProgrammeSemaine } from "@/lib/presences/core";
import { DUREE_ESSAI_JOURS, enEssai, finDEssaiParDefaut, suiviDesSemaines } from "@/lib/presences/suivi";
import type { FicheSuivi } from "@/lib/presences/suivi-queries";
import type { Occurrence } from "@/lib/schedule/core";

/**
 * Tests de la liaison fiches <-> comptes Discord et des tableaux de presences de
 * l'admin. `npm run test:fiches`. Sans base ni reseau.
 */

let ko = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "OK   " : "ECHEC"}  ${label}${detail ? "  " + detail : ""}`);
  if (!ok) ko++;
};

console.log("NOMS");
check("lettres decoratives Unicode ramenees aux lettres ordinaires",
      normaliser("ℳ𝒾𝓈𝓀𝒾𝓃 𝒢𝓇𝒶𝓎𝓌𝑒𝑒𝓀/Elo") === "miskin grayweek elo", normaliser("ℳ𝒾𝓈𝓀𝒾𝓃 𝒢𝓇𝒶𝓎𝓌𝑒𝑒𝓀/Elo"));
check("accents, majuscules et emojis retires", normaliser("Émilie  Colette 🫧") === "emilie colette");
check("la partie nom s'arrete a |", partieNom("Lucy Silentrain | Pipoune").trim() === "Lucy Silentrain");
check("la partie nom s'arrete a /, meme en lettres decoratives",
      normaliser(partieNom("ℳ𝒾𝓈𝓀𝒾𝓃 𝒢𝓇𝒶𝓎𝓌𝑒𝑒𝓀/Elo")) === "miskin grayweek");
check("distance d'edition", distance("macclaw", "mcclaw") === 1 && distance("majken", "miskin") === 3 && distance("", "abc") === 3);
check("nom identique : 1", ressemblance("Katarina PearlRiver", "Katarina PearlRiver | Kat").score === 1);
check("une lettre d'ecart sur un mot long : proche", ressemblance("Holly Macclaw", "Holly Mcclaw").score === 0.95);
check("le surnom apres | ne compte pas", ressemblance("Emma ElfWorth", "Eva | Emma ElfWorth").score === 0);
check("un seul mot court en commun n'est pas distinctif", !ressemblance("Lucy Silentrain", "Lucy").distinctif);

console.log("\nRAPPROCHEMENT (donnees reelles du serveur, 16/09/2026)");
{
  const compte = (id: string, ...noms: string[]): CompteDiscord => ({ id, pseudo: noms[0], noms });
  const comptes: CompteDiscord[] = [
    compte("k", "Katarina PearlRiver | Kat", "katarina"),
    compte("h", "Holly Mcclaw | Mamie Colette 🫧", "Holly Mcclaw", "Mamie Colette 🫧"),
    compte("au", "Auristela Greatkin | Léa"),
    compte("mj", "ℳ𝒾𝓈𝓀𝒾𝓃 𝒢𝓇𝒶𝓎𝓌𝑒𝑒𝓀/Elo", "Elooo", "elo.clnnn"),
    compte("lu", "Lucy Silentrain | Pipoune"),
    compte("v", "Violeta Dusksten | Vava"),
    compte("st", "Stella summerhaven | Stellou"),
    compte("ab", "Abigael Mister | Émilie"),
    compte("bo", "Bodhi Sparrowrider | Bodytobody"),
    compte("em", "Emma ElfWorth | Eva"),
    compte("ma", "Maddisson lightningdragon | Mimi"),
    compte("da", "Dakota Skyroad"),
    compte("ca", "ItsCastoor", "itscastoor"),
  ];
  const fiches = [
    "Katarina PearlRiver", "Holly Macclaw", "Auristela Greatkin", "Majken GrayWeek", "Lucy Silentrain",
    "Violeta Dusksten", "Stella summerhaven", "Abigael Mister", "Bodhi SparrowRider", "Emma ElfWorth",
    "Maddisson LightningDragon",
  ].map((nom, i) => ({ id: i + 1, nom, discordUserId: null }));
  const s = rapprocher(fiches, comptes);
  const attendu = ["k", "h", "au", "mj", "lu", "v", "st", "ab", "bo", "em", "ma"];
  const obtenu = fiches.map((f) => s.get(f.id)?.compteId ?? "-");
  check("les 11 fiches trouvent leur compte", obtenu.join(",") === attendu.join(","), obtenu.join(","));
  check("Holly Macclaw / Holly Mcclaw : proche, pas identique", s.get(2)?.confiance === "proche");
  check("Majken GrayWeek / Miskin Grayweek : proche, par le nom de famille", s.get(4)?.confiance === "proche");
  check("Katarina : identique", s.get(1)?.confiance === "identique");
  check("aucune fiche ne recoit Dakota ni ItsCastoor", ![...s.values()].some((x) => x.compteId === "da" || x.compteId === "ca"));

  const dejaLiee = rapprocher([{ id: 1, nom: "Katarina PearlRiver", discordUserId: "k" }, { id: 2, nom: "Katarina PearlRiver", discordUserId: null }], comptes);
  check("une fiche deja liee ne recoit pas de suggestion, et son compte n'est propose a personne", dejaLiee.size === 0);

  const deux = rapprocher([{ id: 1, nom: "Stella Moon", discordUserId: null }], [compte("a", "Stella Moon | A"), compte("b", "Stella Moon | B")]);
  check("deux comptes aussi ressemblants : aucune suggestion plutot qu'un tirage", deux.size === 0);

  const unCompteDeuxFiches = rapprocher(
    [{ id: 1, nom: "Holly Macclaw", discordUserId: null }, { id: 2, nom: "Holly Mcclaw", discordUserId: null }],
    [compte("h", "Holly Mcclaw")],
  );
  check("un compte n'est propose qu'a la fiche qui lui ressemble le plus",
        unCompteDeuxFiches.size === 1 && unCompteDeuxFiches.get(2)?.compteId === "h");

  check("un prenom long en commun ne suffit pas non plus : il vient d'une liste fermee",
        rapprocher([{ id: 1, nom: "Stella Moonfield", discordUserId: null }], [compte("s", "Stella | Coco")]).size === 0 &&
        rapprocher([{ id: 1, nom: "Holly Swiftstar", discordUserId: null }], [compte("h", "Holly Mcclaw | Mamie Colette")]).size === 0);
  const dispute = rapprocher(
    [{ id: 1, nom: "Luna Grayweek", discordUserId: null }, { id: 2, nom: "Nova Grayweek", discordUserId: null }],
    [compte("g", "Miskin Grayweek")],
  );
  check("deux fiches aussi proches d'un meme compte : aucune des deux ne le recoit", dispute.size === 0);
  const famille = rapprocher(
    [{ id: 1, nom: "Luna Grayweek", discordUserId: null }, { id: 2, nom: "Majken GrayWeek", discordUserId: null }],
    [compte("lu", "Luna Grayweek | Lulu"), compte("mj", "ℳ𝒾𝓈𝓀𝒾𝓃 𝒢𝓇𝒶𝓎𝓌𝑒𝑒𝓀/Elo")],
  );
  check("meme nom de famille : le compte identique de l'une ne rend pas l'autre ambigue",
        famille.get(1)?.compteId === "lu" && famille.get(2)?.compteId === "mj", JSON.stringify([...famille]));
  check("un prenom court en commun ne suffit pas",
        rapprocher([{ id: 1, nom: "Emma Nightfall", discordUserId: null }], [compte("e", "Emma ElfWorth | Eva")]).size === 0);
}

console.log("\nENREGISTREMENT DES LIENS");
{
  const ID_K = "111111111111111111";
  const ID_H = "222222222222222222";
  const fiches = [
    { id: 1, nom: "Katarina", discordUserId: null },
    { id: 2, nom: "Holly", discordUserId: ID_H },
    { id: 3, nom: "Nouvelle", discordUserId: null },
  ];
  // Ce que le formulaire renvoie de l'état affiché : identique à la base, sauf essai contraire.
  const vu = (...ids: number[]) => new Map(ids.map((id) => [id, fiches.find((x) => x.id === id)?.discordUserId ?? ""]));
  const r = liensAEcrire(fiches, new Map([[1, ID_K], [2, ID_H]]), vu(1, 2));
  check("seules les fiches qui changent sont ecrites", r.ok && r.changements.length === 1 && r.changements[0].ficheId === 1);
  const vider = liensAEcrire(fiches, new Map([[2, ""]]), vu(2));
  check("choisir « aucun compte » delie", vider.ok && vider.changements[0]?.discordUserId === null);
  const echange = liensAEcrire(
    [{ id: 1, discordUserId: ID_K }, { id: 2, discordUserId: ID_H }],
    new Map([[1, ID_H], [2, ID_K]]),
    new Map([[1, ID_K], [2, ID_H]]),
  );
  check("echanger deux comptes entre deux fiches est permis", echange.ok && echange.changements.length === 2);
  const doublon = liensAEcrire(fiches, new Map([[1, ID_K], [3, ID_K]]), vu(1, 3));
  check("un compte choisi pour deux fiches : refuse, en nommant les deux", !doublon.ok && doublon.motif === "doublon" && doublon.ficheIds.join() === "1,3");
  const contreLaBase = liensAEcrire(fiches, new Map([[1, ID_H]]), vu(1));
  check("un compte deja lie a une fiche absente du formulaire : refuse", !contreLaBase.ok);
  check("un identifiant fabrique : refuse", !liensAEcrire(fiches, new Map([[1, "1 OR 1=1"]]), vu(1)).ok);
  // Onglet ouvert quand Holly n'était pas liée ; liée depuis ailleurs.
  const perime = liensAEcrire(fiches, new Map([[2, ""]]), new Map([[2, ""]]));
  check("formulaire perime (lien change depuis l'affichage) : tout est refuse", !perime.ok && perime.motif === "perime" && perime.ficheIds.join() === "2");
  check("sans valeur d'affichage renvoyee : refuse aussi", !liensAEcrire(fiches, new Map([[1, ID_K]]), new Map()).ok);

  // Le formulaire tel que le navigateur l'envoie.
  const lu = lireFormulaireLiens([
    ["discord-1", ""], ["avant-1", ""], ["accepter-1", ID_K],
    ["discord-2", ID_H], ["avant-2", ID_H],
    ["discord-3", ""], ["avant-3", ""],
    ["$ACTION_ID_x", ""], ["discord-abc", "1"],
  ]);
  check("une suggestion cochee devient le choix de sa fiche", lu.soumis.get(1) === ID_K);
  check("une suggestion non cochee n'ecrit rien : la liste reste vide", lu.soumis.get(3) === "");
  check("les champs etrangers sont ignores", lu.soumis.size === 3 && lu.avant.size === 3);
  const choixExplicite = lireFormulaireLiens([["discord-1", ID_H], ["avant-1", ""], ["accepter-1", ID_K]]);
  check("un compte choisi dans la liste l'emporte sur la case cochee", choixExplicite.soumis.get(1) === ID_H);
  const aucunGeste = lireFormulaireLiens([["discord-1", ""], ["avant-1", ""], ["discord-2", ID_H], ["avant-2", ID_H]]);
  const r2 = liensAEcrire(fiches, aucunGeste.soumis, aucunGeste.avant);
  check("enregistrer sans rien toucher n'ecrit rien — une suggestion refusee ne revient pas", r2.ok && r2.changements.length === 0);
}

console.log("\nTABLEAU DES PRESENCES");
{
  const occ = (key: string, date: string, startTime = "20:00"): Occurrence => ({
    key, kind: key.startsWith("extra") ? "extra" : "slot", slotId: null, overrideId: null, eventSlug: null,
    date, startTime, endTime: null, title: "Dressage", description: null, category: "dressage",
    cancelled: false, reason: null, modified: false,
  });
  // Mercredi 11 novembre 2026, 19 h a Paris : la semaine du 9 est en cours.
  const AUJOURDHUI = "2026-11-11";
  const maintenant = { date: AUJOURDHUI, heure: "19:00" };
  const lundis = ["2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16"];
  const prog = (activites: Occurrence[], annulees: string[] = []): ProgrammeSemaine => ({ activites, annulees: new Set(annulees) });
  const programmes = new Map<string, ProgrammeSemaine>([
    ["2026-10-19", prog([occ("slot-1-2026-10-19", "2026-10-19"), occ("slot-2-2026-10-21", "2026-10-21")])],
    // Vacances du club : rien au programme.
    ["2026-10-26", prog([])],
    // La seance du jeudi 5 a ete annulee : elle sort du programme et ses presences ne comptent plus.
    ["2026-11-02", prog(
      [occ("slot-1-2026-11-02", "2026-11-02"), occ("slot-2-2026-11-04", "2026-11-04"), occ("extra-5", "2026-11-07", "15:00")],
      ["slot-3-2026-11-05"],
    )],
    ["2026-11-09", prog([occ("slot-1-2026-11-09", "2026-11-09"), occ("slot-2-2026-11-11", "2026-11-11"), occ("extra-6", "2026-11-14", "15:00")])],
    ["2026-11-16", prog([occ("slot-1-2026-11-16", "2026-11-16"), occ("slot-2-2026-11-18", "2026-11-18")])],
  ]);
  const fiche = (id: number, nom: string, p: Partial<FicheSuivi> = {}): FicheSuivi => ({
    id, nom, active: true, discordUserId: null, arriveeLe: null, essaiJusquAu: null, depart: null, departLe: null, ...p,
  });
  const fiches: FicheSuivi[] = [
    fiche(1, "Katarina", { discordUserId: "k" }),
    fiche(2, "Holly", { discordUserId: "h", arriveeLe: "2026-11-04", essaiJusquAu: "2026-11-20" }),
    fiche(3, "Majken"),
    fiche(4, "Ancienne", { active: false, discordUserId: "x", depart: "quitte", departLe: "2026-10-30" }),
    fiche(5, "Recalee", { active: false, depart: "recalee", departLe: "2026-11-01" }),
    fiche(6, "Bianca", { discordUserId: "b", arriveeLe: "2026-10-20", essaiJusquAu: "2026-11-05" }),
  ];
  let n = 0;
  const pr = (compte: string, key: string, date: string, pseudo = compte): Presence =>
    ({ id: ++n, discordUserId: compte, discordUsername: pseudo, occurrenceKey: key, date });
  const presences: Presence[] = [
    pr("k", "slot-1-2026-10-19", "2026-10-19"), pr("k", "slot-2-2026-10-21", "2026-10-21"),
    pr("k", "slot-1-2026-11-02", "2026-11-02"),
    // Une seance ANNULEE depuis : meme un jour passe, elle ne compte pas (passe fige compris).
    pr("k", "slot-3-2026-11-05", "2026-11-05"),
    pr("k", "slot-1-2026-11-09", "2026-11-09"), pr("k", "slot-2-2026-11-11", "2026-11-11"),
    pr("h", "slot-2-2026-11-04", "2026-11-04"), pr("h", "extra-5", "2026-11-07"), pr("h", "extra-6", "2026-11-14"),
    pr("x", "slot-1-2026-11-09", "2026-11-09", "Ancienne | A"),
    pr("z", "slot-2-2026-11-11", "2026-11-11", "Zoe d'avant"), pr("z", "extra-6", "2026-11-14", "Zoe"),
    pr("b", "slot-2-2026-10-21", "2026-10-21"), pr("b", "slot-1-2026-11-02", "2026-11-02"),
    pr("b", "slot-2-2026-11-04", "2026-11-04"), pr("b", "extra-5", "2026-11-07"),
  ];
  const parCompte = presencesParCompte(presences);
  const de = (compte: string) => parCompte.get(compte) ?? [];

  const lignes = lignesDuSuivi(fiches, presences);
  check("lignes : fiches actives dans l'ordre du site, puis comptes sans fiche active par nom",
        lignes.map((l) => l.cle).join() === "fiche-1,fiche-2,fiche-3,fiche-6,compte-x,compte-z", lignes.map((l) => l.cle).join());
  check("un compte d'une fiche desactivee garde le nom de la fiche", lignes[4].nom === "Ancienne" && lignes[4].note === "fiche-desactivee" && !lignes[4].fiche);
  check("un compte sans fiche : son dernier pseudo", lignes[5].nom === "Zoe" && lignes[5].note === "sans-fiche");
  check("une fiche active sans compte garde sa ligne", lignes[2].fiche?.id === 3 && lignes[2].discordUserId === null);
  check("sans presences : les fiches actives seules", lignesDuSuivi(fiches, []).map((l) => l.cle).join() === "fiche-1,fiche-2,fiche-3,fiche-6");

  // Ce que fait la page pour chaque ligne du tableau : le juge commun, rien d'autre.
  const suivi = (f: FicheSuivi, excusees: string[] = []) => suiviDesSemaines({
    lundis, aujourdHui: AUJOURDHUI, arriveeLe: f.arriveeLe, excusees: new Set(excusees), programmes,
    presences: f.discordUserId ? de(f.discordUserId) : [],
  });
  const statuts = (s: ReturnType<typeof suivi>) => s.cases.map((c) => `${c.statut}:${c.compte}`).join(" ");
  const kat = suivi(fiches[0]);
  check("Katarina : jugee, sans activite, jugee, en cours, a venir",
        statuts(kat) === "jugee:2 sans-activite:0 jugee:1 en-cours:2 a-venir:0", statuts(kat));
  check("une semaine sans activite n'est ni exigee ni manquee", kat.attendu === 6 && kat.total === 5 && kat.manquees === 1,
        JSON.stringify({ t: kat.total, a: kat.attendu, m: kat.manquees }));
  check("la case jugee sous le minimum le dit", kat.cases[2].atteint === false && kat.cases[0].atteint === true && kat.cases[1].atteint === null);
  const katExcusee = suivi(fiches[0], ["2026-11-02"]);
  check("semaine excusee : ni exigee ni manquee", katExcusee.cases[2].statut === "excusee" && katExcusee.manquees === 0 && katExcusee.attendu === 4);
  const holly = suivi(fiches[1]);
  check("arrivee en cours de periode : rien avant, semaine d'arrivee non exigee",
        statuts(holly) === "avant:0 avant:0 arrivee:2 en-cours:1 a-venir:0" && holly.attendu === 2 && holly.manquees === 0, statuts(holly));
  const majken = suivi(fiches[2]);
  check("fiche sans compte : zero partout, deux semaines manquees", majken.manquees === 2 && majken.total === 0, statuts(majken));

  const semaine = bilansDeLaSemaine({
    lignes: lignesDuSuivi(fiches, presences.filter((p) => p.date >= "2026-11-09" && p.date <= "2026-11-15")),
    lundi: "2026-11-09", aujourdHui: AUJOURDHUI, programme: programmes.get("2026-11-09")!, presences: parCompte,
    excusees: new Set([6]),
  });
  const vu = (cle: string) => semaine.find((b) => b.ligne.cle === cle)!;
  check("semaine : 2 annoncees, minimum atteint", vu("fiche-1").compte === 2 && !vu("fiche-1").sous && vu("fiche-1").concernee);
  check("semaine : 1 annoncee, en dessous", vu("fiche-2").compte === 1 && vu("fiche-2").sous);
  check("semaine : sans compte, en dessous", vu("fiche-3").sous);
  check("semaine excusee : non concernee, pas en dessous", vu("fiche-6").statut === "excusee" && !vu("fiche-6").concernee && !vu("fiche-6").sous);
  check("semaine : les comptes sans fiche active figurent", vu("compte-x").compte === 1 && vu("compte-z").compte === 2);
  const arrivee = bilansDeLaSemaine({
    lignes: lignesDuSuivi(fiches, []), lundi: "2026-11-02", aujourdHui: AUJOURDHUI,
    programme: programmes.get("2026-11-02")!, presences: parCompte, excusees: new Set(),
  });
  check("semaine d'arrivee : non concernee", arrivee[1].statut === "arrivee" && !arrivee[1].concernee);
  check("semaine passee sous le minimum : jugee (la seance annulee ne compte pas)",
        arrivee[0].statut === "jugee" && arrivee[0].sous && arrivee[0].compte === 1 && arrivee[0].horsProgramme === 0);
  const vide = bilansDeLaSemaine({
    lignes: lignesDuSuivi(fiches, []), lundi: "2026-10-26", aujourdHui: AUJOURDHUI, programme: prog([]), presences: parCompte, excusees: new Set(),
  });
  check("semaine sans activite : personne n'est concerne", vide.every((b) => !b.concernee && !b.sous) && vide[0].statut === "sans-activite");

  const sem = programmes.get("2026-11-09")!;
  const chanceKat = progressionChance("2026-11-09", sem, de("k"), maintenant);
  check("deuxieme chance : seules les activites commencees sont faites",
        chanceKat.faites === 1 && chanceKat.aVenir === 1 && chanceKat.issue === "en-cours", JSON.stringify(chanceKat));
  check("deuxieme chance : reussie quand la 2e activite a commence",
        progressionChance("2026-11-09", sem, de("k"), { date: AUJOURDHUI, heure: "20:00" }).issue === "reussie");
  check("deuxieme chance : echouee pour une semaine terminee sous le minimum",
        progressionChance("2026-11-02", programmes.get("2026-11-02")!, de("k"), maintenant).issue === "echouee");
  check("deuxieme chance : a venir", progressionChance("2026-11-16", programmes.get("2026-11-16")!, de("k"), maintenant).issue === "a-venir");
  check("deuxieme chance sur une semaine vide : impossible", progressionChance("2026-10-26", prog([]), de("k"), maintenant).impossible);

  check("essai : les semaines de l'arrivee a la fin", semainesDeLEssai(fiches[1], AUJOURDHUI).join() === "2026-11-02,2026-11-09,2026-11-16");
  check("essai sans arrivee : rien a charger, et rien d'invente",
        semainesDeLEssai(fiche(9, "X", { essaiJusquAu: "2026-11-20" }), AUJOURDHUI).length === 0 &&
          presencesPendantEssai(fiche(9, "X", { essaiJusquAu: "2026-11-20" }), [], programmes, maintenant) === null);
  // Un an en arriere (52 semaines), la courante, et les 8 semaines ou l'on peut deja s'annoncer.
  const long = semainesDeLEssai(fiche(9, "X", { arriveeLe: "2020-01-01", essaiJusquAu: "2030-01-01" }), AUJOURDHUI);
  check("essai tres long : borne a un an en arriere et aux semaines ou l'on peut s'annoncer",
        long.length === 52 + 1 + 8 && long[0] === "2025-11-10" && long[long.length - 1] === "2027-01-04", `${long.length} ${long[0]} ${long[long.length - 1]}`);
  const essaiHolly = presencesPendantEssai(fiches[1], de("h"), programmes, maintenant);
  check("presences pendant l'essai : faites et a venir", essaiHolly?.faites === 2 && essaiHolly.aVenir === 1 && essaiHolly.depuis === null, JSON.stringify(essaiHolly));
  const essaiBianca = presencesPendantEssai(fiches[5], de("b"), programmes, maintenant);
  check("presences pendant l'essai : rien apres le dernier jour", essaiBianca?.faites === 3 && essaiBianca.aVenir === 0, JSON.stringify(essaiBianca));
  const essais = fichesEnEssai(fiches, AUJOURDHUI);
  check("membres en essai : en cours d'abord, puis essai termine sans decision",
        essais.map((e) => `${e.fiche.nom}:${e.enCours}`).join() === "Holly:true,Bianca:false");

  const d = departs(fiches);
  check("departs : recalees et ont quitte", d.recalees.map((f) => f.nom).join() === "Recalee" && d.quittees.map((f) => f.nom).join() === "Ancienne");

  check("periode par defaut : les 7 semaines passees et la courante", debutParDefaut(AUJOURDHUI) === "2026-09-21");
  check("periode : ramenee au lundi", debutDuTableau("2026-10-21", AUJOURDHUI) === "2026-10-19");
  check("periode : date impossible ou hors bornes -> par defaut",
        ["2026-13-45", "0000-01-01", "9999-12-31", "1990-01-01", "2027-06-07", undefined, ["2026-10-19"]]
          .every((v) => debutDuTableau(v, AUJOURDHUI) === "2026-09-21"));
  check("blocs voisins : 8 semaines, bornes respectees",
        blocVoisin("2026-09-21", 1, AUJOURDHUI) === "2026-11-16" && blocVoisin("2026-11-16", 1, AUJOURDHUI) === null &&
          blocVoisin("2026-09-21", -1, AUJOURDHUI) === "2026-07-27" && blocVoisin("2025-12-01", -1, AUJOURDHUI) === null);

  console.log("\nPASSE FIGE : un creneau change apres coup");
  // Le programme d'une semaine passee se recalcule depuis les creneaux d'AUJOURD'HUI.
  // Mettre un creneau au repos faisait disparaitre les presences qui y avaient ete
  // faites : une semaine reussie basculait en echec, une deuxieme chance reussie en
  // echouee, et les presences d'un essai fondaient.
  const semaineDu = (lundi: string, ...occurrences: Occurrence[]) => programmeDeLaSemaine([{ date: lundi, dayOfWeek: 1, occurrences }]);
  const repos = (o: Occurrence): Occurrence => ({ ...o, category: "repos" });
  const lundi1 = occ("slot-1-2026-11-02", "2026-11-02");
  const mercredi2 = occ("slot-2-2026-11-04", "2026-11-04");
  const samedi5 = occ("extra-5", "2026-11-07", "15:00");
  const avant = semaineDu("2026-11-02", lundi1, mercredi2, samedi5);
  const auRepos = semaineDu("2026-11-02", lundi1, repos(mercredi2), samedi5);
  const supprime = semaineDu("2026-11-02", lundi1, samedi5);
  const annule = semaineDu("2026-11-02", lundi1, { ...mercredi2, cancelled: true }, samedi5);
  const lea = fiche(20, "Lea", { discordUserId: "l", arriveeLe: "2026-09-01" });
  const deLea = [pr("l", lundi1.key, lundi1.date), pr("l", mercredi2.key, mercredi2.date)];
  const juge = (programme: ProgrammeSemaine) => suiviDesSemaines({
    lundis: ["2026-11-02"], aujourdHui: AUJOURDHUI, arriveeLe: lea.arriveeLe, excusees: new Set(),
    programmes: new Map([["2026-11-02", programme]]), presences: deLea,
  }).cases[0];
  check("avant le changement : la semaine est jugee reussie", juge(avant).statut === "jugee" && juge(avant).atteint === true);
  check("creneau mis au repos apres coup : la semaine jugee reste ✓",
        juge(auRepos).statut === "jugee" && juge(auRepos).atteint === true && juge(auRepos).compte === 2, JSON.stringify(juge(auRepos)));
  check("creneau supprime apres coup : la semaine jugee reste ✓", juge(supprime).atteint === true && juge(supprime).compte === 2);
  check("seance ANNULEE apres coup : elle sort du compte", juge(annule).atteint === false && juge(annule).compte === 1);

  // Le cas COURANT : une semaine de DEUX activites exactement, dont l'une est mise au repos
  // apres coup (revue du tour 2). Il ne reste qu'une activite au programme recalcule : sans
  // les presences de TOUT LE MONDE, qui disent que le mercredi a eu lieu, ✓ comme ✗
  // devenaient « – » (la semaine « non exigee »). Les deux ecrans passent par le juge commun.
  const deuxActivites = semaineDu("2026-11-02", lundi1, mercredi2);
  const deuxAuRepos = semaineDu("2026-11-02", lundi1, repos(mercredi2));
  const deuxAnnulee = semaineDu("2026-11-02", lundi1, { ...mercredi2, cancelled: true });
  const paul = fiche(22, "Paul", { discordUserId: "p", arriveeLe: "2026-09-01" });
  // Lea a fait les deux ; Paul n'a rien annonce.
  const tableauDeux = (programme: ProgrammeSemaine) =>
    lignesDuTableau({
      lignes: lignesDuSuivi([lea, paul], []), lundis: ["2026-11-02"], aujourdHui: AUJOURDHUI,
      excuses: new Map(), programmes: new Map([["2026-11-02", programme]]), parCompte: presencesParCompte(deLea),
    });
  const caseDe = (t: ReturnType<typeof tableauDeux>, nom: string) => t.find((l) => l.ligne.nom === nom)!.suivi.cases[0];
  check("2 activites, rien de change : Lea ✓, Paul ✗",
        caseDe(tableauDeux(deuxActivites), "Lea").atteint === true && caseDe(tableauDeux(deuxActivites), "Paul").atteint === false);
  check("2 activites dont une mise au repos apres coup : Lea reste ✓ (jugee, 2 presences)",
        caseDe(tableauDeux(deuxAuRepos), "Lea").statut === "jugee" && caseDe(tableauDeux(deuxAuRepos), "Lea").atteint === true &&
          caseDe(tableauDeux(deuxAuRepos), "Lea").compte === 2, JSON.stringify(caseDe(tableauDeux(deuxAuRepos), "Lea")));
  check("... et Paul reste ✗ (jugee), il ne devient pas « – » : le verdict ne depend pas de qui regarde",
        caseDe(tableauDeux(deuxAuRepos), "Paul").statut === "jugee" && caseDe(tableauDeux(deuxAuRepos), "Paul").atteint === false,
        JSON.stringify(caseDe(tableauDeux(deuxAuRepos), "Paul")));
  check("... le tableau compte la semaine manquee de Paul",
        tableauDeux(deuxAuRepos).find((l) => l.ligne.nom === "Paul")!.suivi.manquees === 1);
  // Ce que l'ecran faisait : le juge, avec les seules presences de Paul (aucune).
  check("sans les presences de tous, Paul passait de ✗ a « – » (le defaut corrige)",
        suiviDesSemaines({
          lundis: ["2026-11-02"], aujourdHui: AUJOURDHUI, arriveeLe: paul.arriveeLe, excusees: new Set(),
          programmes: new Map([["2026-11-02", deuxAuRepos]]), presences: [],
        }).cases[0].statut === "sans-activite");
  check("2 activites dont une ANNULEE apres coup : la semaine n'est plus exigee, pour tous",
        caseDe(tableauDeux(deuxAnnulee), "Paul").statut === "sans-activite" && caseDe(tableauDeux(deuxAnnulee), "Lea").statut === "sans-activite");
  const bilans2 = bilansDeLaSemaine({
    lignes: lignesDuSuivi([lea, paul], []), lundi: "2026-11-02", aujourdHui: AUJOURDHUI, programme: deuxAuRepos,
    presences: presencesParCompte(deLea), excusees: new Set(),
  });
  const bLea2 = bilans2.find((b) => b.ligne.nom === "Lea")!;
  const bPaul2 = bilans2.find((b) => b.ligne.nom === "Paul")!;
  check("vue Semaine, 2 activites dont une au repos : Lea ✓, Paul ✗ concerne et sous le minimum",
        bLea2.statut === "jugee" && bLea2.concernee && !bLea2.sous && bPaul2.statut === "jugee" && bPaul2.concernee && bPaul2.sous,
        JSON.stringify({ l: bLea2.statut, p: bPaul2.statut }));
  check("le tableau et la vue Semaine rendent le meme verdict pour la meme personne",
        caseDe(tableauDeux(deuxAuRepos), "Paul").statut === bPaul2.statut && caseDe(tableauDeux(deuxAuRepos), "Lea").statut === bLea2.statut);

  const [bLea] = bilansDeLaSemaine({
    lignes: lignesDuSuivi([lea], []), lundi: "2026-11-02", aujourdHui: AUJOURDHUI, programme: auRepos,
    presences: presencesParCompte(deLea), excusees: new Set(),
  });
  check("vue Semaine : la presence faite compte, et la ligne sait qu'elle n'a pas de colonne",
        bLea.compte === 2 && !bLea.sous && bLea.horsProgramme === 1 && bLea.cles.has(mercredi2.key), JSON.stringify({ ...bLea, ligne: undefined, cles: [...bLea.cles] }));

  check("la mention « hors programme » s'accorde au singulier comme au pluriel",
        phraseHorsProgramme(1) === "+ 1 présence faite sur une activité retirée du programme depuis" &&
          phraseHorsProgramme(2) === "+ 2 présences faites sur des activités retirées du programme depuis", phraseHorsProgramme(2));

  check("deuxieme chance reussie : le reste apres la mise au repos du creneau",
        progressionChance("2026-11-02", avant, deLea, maintenant).issue === "reussie" &&
          progressionChance("2026-11-02", auRepos, deLea, maintenant).issue === "reussie" &&
          progressionChance("2026-11-02", auRepos, deLea, maintenant).faites === 2);
  // Semaine en cours : le lundi est passe, la seance de ce soir 18 h a commence.
  const lundi9 = occ("slot-1-2026-11-09", "2026-11-09");
  const ceSoir = occ("slot-2-2026-11-11", "2026-11-11", "18:00");
  const deLea9 = [pr("l", lundi9.key, lundi9.date), pr("l", ceSoir.key, ceSoir.date)];
  const chanceEnCours = progressionChance("2026-11-09", semaineDu("2026-11-09", repos(lundi9), ceSoir, occ("extra-6", "2026-11-14", "15:00")), deLea9, maintenant);
  check("deuxieme chance en cours : le lundi fait compte, meme son creneau passe au repos depuis",
        chanceEnCours.faites === 2 && chanceEnCours.aVenir === 0 && chanceEnCours.issue === "reussie", JSON.stringify(chanceEnCours));
  // Aujourd'hui n'est pas encore du passe : une presence du jour sur une activite retiree ne compte pas.
  const chanceDuJour = progressionChance("2026-11-09", semaineDu("2026-11-09", lundi9, repos(ceSoir)), deLea9, maintenant);
  check("deuxieme chance : une presence du jour sur un creneau retire ne compte pas", chanceDuJour.faites === 1, JSON.stringify(chanceDuJour));

  const essaiLea = fiche(21, "Lea", { discordUserId: "l", arriveeLe: "2026-11-02", essaiJusquAu: "2026-11-08" });
  const rLea = presencesPendantEssai(essaiLea, deLea, new Map([["2026-11-02", auRepos]]), maintenant);
  check("essai : les presences faites survivent a la mise au repos du creneau", rLea?.faites === 2 && rLea.aVenir === 0, JSON.stringify(rLea));

  console.log("\nESSAI ANCIEN");
  // Revue : arrivee le 2 mars, essai jusqu'au 30 avril, vu le 30 octobre. La borne de
  // 26 semaines ramenait le debut au 27 avril : « 2 » pour 18 presences reelles, sur
  // la ligne ou l'on decide de valider l'essai.
  const ici = { date: "2026-10-30", heure: "12:00" };
  const nora = fiche(30, "Nora", { discordUserId: "n", arriveeLe: "2026-03-02", essaiJusquAu: "2026-04-30" });
  const semainesNora = semainesDeLEssai(nora, ici.date);
  check("essai termine il y a six mois : compte depuis l'arrivee", semainesNora[0] === "2026-03-02" && semainesNora.length === 9, semainesNora.join());
  const deuxParSemaine = (l: string) => [occ(`slot-1-${l}`, l), occ(`slot-2-${addDays(l, 2)}`, addDays(l, 2))];
  const programmesNora = new Map(semainesNora.map((l) => [l, prog(deuxParSemaine(l))]));
  const deNora = semainesNora.flatMap((l) => deuxParSemaine(l).map((o) => pr("n", o.key, o.date)));
  const rNora = presencesPendantEssai(nora, deNora, programmesNora, ici);
  check("essai termine : les 18 presences sont comptees, sans borne a afficher", rNora?.faites === 18 && rNora.depuis === null, JSON.stringify(rNora));
  const iris = fiche(31, "Iris", { discordUserId: "i", arriveeLe: "2024-01-08", essaiJusquAu: "2026-01-31" });
  const rIris = presencesPendantEssai(iris, [], new Map(), ici);
  check("essai plus ancien qu'un an : le premier jour compte est rendu, pour etre affiche",
        rIris?.depuis === "2025-10-27" && semainesDeLEssai(iris, ici.date)[0] === "2025-10-27", JSON.stringify(rIris));
  check("un essai compte n'est pas « hors borne »", rNora?.horsBorne === false && rIris?.horsBorne === false);

  // Revue : arrivee le 02/06/2025, essai jusqu'au 31/08/2025, vu le 30/10/2026. Rien n'est
  // charge, et l'ecran affichait « 0 », « compte depuis le 27/10/2025 » — une date POSTERIEURE
  // a la fin de l'essai —, sur la ligne ou l'on decide de valider ou de recaler.
  const ancien = fiche(32, "Ancienne", { discordUserId: "a", arriveeLe: "2025-06-02", essaiJusquAu: "2025-08-31" });
  const rAncien = presencesPendantEssai(ancien, [], new Map(), ici);
  check("essai termine il y a plus d'un an : aucune semaine chargee",
        semainesDeLEssai(ancien, ici.date).length === 0);
  check("... et un etat distinct, pas « 0 » : faites et a venir inconnus, hors borne, aucune date « depuis »",
        rAncien?.horsBorne === true && rAncien.faites === null && rAncien.aVenir === null && rAncien.depuis === null, JSON.stringify(rAncien));
  // La borne basse est le 27/10/2025 : un essai qui finit ce jour-la est encore compte (un jour), la veille non.
  const finLe = (jour: string) => presencesPendantEssai(fiche(33, "X", { arriveeLe: "2025-06-02", essaiJusquAu: jour }), [], new Map(), ici);
  check("l'essai qui finit le jour de la borne est compte, celui de la veille est hors borne",
        finLe("2025-10-27")?.horsBorne === false && finLe("2025-10-26")?.horsBorne === true);
  const ligneEssai = (faites: number | null, horsBorne: boolean) =>
    renderToStaticMarkup(createElement(TableauEssais, {
      essais: [{ fiche: ancien, enCours: false, faites, aVenir: faites === null ? null : 0, depuis: null, horsBorne }],
    }));
  const htmlAncien = ligneEssai(null, true);
  check("l'ecran dit « non compte : essai termine il y a plus d'un an », sans chiffre ni « arrivee inconnue »",
        htmlAncien.includes("non compté : essai terminé il y a plus d&#x27;un an") && !htmlAncien.includes("arrivée inconnue") &&
          !htmlAncien.includes(">0<"), htmlAncien.slice(htmlAncien.indexOf("<tbody")));
  check("un essai sans arrivee garde son « ? », un essai compte son chiffre",
        ligneEssai(null, false).includes("arrivée inconnue") && ligneEssai(3, false).includes(">3<") && !ligneEssai(3, false).includes("non compté"));
}

console.log("\nFICHE : ARRIVEE, ESSAI ET DEPART A L'ENREGISTREMENT");
{
  const JOUR = "2026-10-30";
  const enregistrer = (values: Record<string, unknown>, etaitActive: boolean | null) => {
    const v = { ...values };
    appliquerSuiviDeLaFiche(v, etaitActive, JOUR);
    return v;
  };
  check("creation sans arrivee : aujourd'hui", enregistrer({ isActive: true, arriveeLe: null }, null).arriveeLe === JOUR);
  check("creation avec arrivee : gardee", enregistrer({ isActive: true, arriveeLe: "2026-09-01" }, null).arriveeLe === "2026-09-01");
  // Revue : brouillon d'une candidature acceptee, relie puis coche « Actif » en le modifiant.
  check("brouillon inactif active sans arrivee : aujourd'hui (pas « 7 semaines sous le minimum »)",
        enregistrer({ isActive: true, arriveeLe: null }, false).arriveeLe === JOUR);
  check("brouillon inactif active avec une arrivee saisie : gardee",
        enregistrer({ isActive: true, arriveeLe: "2026-10-01" }, false).arriveeLe === "2026-10-01");
  check("fiche deja active dont on vide l'arrivee : reste vide",
        enregistrer({ isActive: true, arriveeLe: null }, true).arriveeLe === null);
  check("fiche inactive qui le reste : pas d'arrivee inventee",
        enregistrer({ isActive: false, arriveeLe: null }, false).arriveeLe === null);
  check("fiche CREEE inactive (brouillon, archive) : pas d'arrivee posee a la creation",
        enregistrer({ isActive: false, arriveeLe: null }, null).arriveeLe === null);
  check("fiche creee avec un depart : pas d'arrivee inventee non plus",
        enregistrer({ isActive: true, arriveeLe: null, depart: "quitte" }, null).arriveeLe === null);

  // Revue du tour 2 : candidature acceptee le 05/10, fiche reliee et cochee « Actif » le
  // 30/10 sans toucher a l'arrivee. L'arrivee posee a l'acceptation restait au 05/10 :
  // « ✗ 2 semaines sous le minimum », et la regle d'activation ne servait a rien.
  {
    const aujourdHui = "2026-10-30";
    const lundis = ["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"];
    const deuxActivites = (l: string): ProgrammeSemaine => ({
      activites: [
        { key: `slot-1-${l}`, kind: "slot", slotId: null, overrideId: null, eventSlug: null, date: l, startTime: "20:00", endTime: null,
          title: "Dressage", description: null, category: "dressage", cancelled: false, reason: null, modified: false },
        { key: `slot-2-${addDays(l, 2)}`, kind: "slot", slotId: null, overrideId: null, eventSlug: null, date: addDays(l, 2), startTime: "20:00", endTime: null,
          title: "Saut", description: null, category: "dressage", cancelled: false, reason: null, modified: false },
      ],
      annulees: new Set(),
    });
    const programmes = new Map(lundis.map((l) => [l, deuxActivites(l)]));
    const juger = (arriveeLe: string | null) =>
      suiviDesSemaines({ lundis, aujourdHui, arriveeLe, excusees: new Set(), programmes, presences: [] });

    // L'acceptation du 05/10 : ni arrivee ni activation, le brouillon est enregistre tel quel.
    const brouillon = { isActive: false, arriveeLe: null as string | null };
    // L'activation du 30/10 : le formulaire renvoie l'arrivee VIDE du brouillon, « Actif » coche.
    const activation = { isActive: true, arriveeLe: brouillon.arriveeLe };
    appliquerSuiviDeLaFiche(activation, false, aujourdHui);
    check("brouillon d'une candidature acceptee le 05/10, active le 30/10 : arrivee le 30/10",
          activation.arriveeLe === "2026-10-30", String(activation.arriveeLe));
    const bonne = juger(activation.arriveeLe);
    check("... aucune semaine passee jugee, la semaine d'activation est « arrivee »",
          bonne.manquees === 0 && bonne.cases.map((c) => c.statut).join() === "avant,avant,avant,arrivee", bonne.cases.map((c) => c.statut).join());
    const perimee = juger("2026-10-05");
    check("(l'arrivee posee a l'acceptation, elle, jugeait 2 semaines ✗ : le defaut que corrige le retrait)",
          perimee.manquees === 2, `manquees ${perimee.manquees}`);
  }
  // `setApplicationStatus` ne doit plus poser d'arrivee : le brouillon la recevrait trop tot.
  {
    const source = readFileSync(new URL("../app/admin/(panel)/recrutement/actions.ts", import.meta.url), "utf8");
    // Le brouillon d'une candidature acceptée est une fiche INACTIVE, sans arrivée : l'arrivée
    // se pose à l'activation (appliquerSuiviDeLaFiche), jamais à l'acceptation.
    const insertion = source.slice(source.indexOf("db.insert(staff).values({"), source.indexOf("db.insert(staff).values({") + 700);
    check("l'acceptation d'une candidature crée une fiche inactive, sans arrivée",
          insertion.includes("isActive: false") && !/arriveeLe\s*:/.test(insertion));
  }
  const partie = enregistrer({ isActive: true, arriveeLe: null, depart: "quitte", departLe: null }, false);
  check("un depart force la fiche inactive, date du jour, et ne compte pas comme une activation",
        partie.isActive === false && partie.departLe === JOUR && partie.arriveeLe === null);
  const inconnu = enregistrer({ isActive: true, arriveeLe: "2026-09-01", depart: "fugue", departLe: "2026-10-01" }, true);
  check("depart inconnu : ramene a aucun, sans date", inconnu.depart === null && inconnu.departLe === null);
  let refuse = false;
  try {
    enregistrer({ isActive: true, arriveeLe: "2026-10-01", essaiJusquAu: "2026-09-30" }, true);
  } catch {
    refuse = true;
  }
  check("fin d'essai avant l'arrivee : refusee", refuse);

  // Essai posé à l'entrée : une semaine, le jour d'arrivée compris.
  check("la duree de l'essai est d'une semaine", DUREE_ESSAI_JOURS === 7);
  check("finDEssaiParDefaut : 7 jours en comptant l'arrivee (30/10 -> 05/11)",
        finDEssaiParDefaut("2026-10-30") === "2026-11-05" && finDEssaiParDefaut("2026-12-30") === "2027-01-05");
  check("finDEssaiParDefaut : une date qui ne designe aucun jour, ou un essai hors calendrier : rien",
        finDEssaiParDefaut("2026-02-31") === null && finDEssaiParDefaut("n'importe quoi") === null &&
          finDEssaiParDefaut("9999-12-31") === null && finDEssaiParDefaut("9999-12-25") === "9999-12-31");
  const entree = enregistrer({ isActive: true, arriveeLe: null, essaiJusquAu: null }, null);
  check("creation active sans arrivee ni essai : essai jusqu'a l'arrivee + 6 jours",
        entree.arriveeLe === JOUR && entree.essaiJusquAu === "2026-11-05", String(entree.essaiJusquAu));
  check("... et c'est bien SEPT jours, le dernier inclus (en essai le 05/11, plus le 06/11)",
        enEssai(entree.essaiJusquAu as string, "2026-11-05") && !enEssai(entree.essaiJusquAu as string, "2026-11-06") &&
          (Date.parse(`${entree.essaiJusquAu}T00:00:00Z`) - Date.parse(`${entree.arriveeLe}T00:00:00Z`)) / 86_400_000 + 1 === DUREE_ESSAI_JOURS);
  check("... la cle absente du formulaire vaut aussi « vide »",
        enregistrer({ isActive: true }, null).essaiJusquAu === "2026-11-05");
  check("... elle apparait dans les membres en essai du suivi, en cours",
        (() => {
          const f = fichesEnEssai([{ id: 1, nom: "Nouvelle", active: true, discordUserId: null, arriveeLe: entree.arriveeLe as string,
            essaiJusquAu: entree.essaiJusquAu as string, depart: null, departLe: null }], JOUR);
          return f.length === 1 && f[0].enCours;
        })());
  check("brouillon d'une candidature (inactif) active : meme essai",
        enregistrer({ isActive: true, arriveeLe: null, essaiJusquAu: null }, false).essaiJusquAu === "2026-11-05");
  check("une fiche staff entre comme les autres (aucune distinction)",
        enregistrer({ isActive: true, isStaff: true, arriveeLe: null, essaiJusquAu: null }, null).essaiJusquAu === "2026-11-05");
  check("arrivee saisie recente : l'essai part de CETTE arrivee",
        enregistrer({ isActive: true, arriveeLe: "2026-10-28", essaiJusquAu: null }, null).essaiJusquAu === "2026-11-03");
  check("arrivee saisie dans le futur : essai a sa suite",
        enregistrer({ isActive: true, arriveeLe: "2026-11-02", essaiJusquAu: null }, null).essaiJusquAu === "2026-11-08");
  check("arrivee saisie dont l'essai finit AUJOURD'HUI (24/10 -> 30/10) : pose",
        enregistrer({ isActive: true, arriveeLe: "2026-10-24", essaiJusquAu: null }, null).essaiJusquAu === "2026-10-30");
  check("arrivee saisie dont l'essai a fini la veille (23/10 -> 29/10) : pas d'essai « termine » colle d'office",
        enregistrer({ isActive: true, arriveeLe: "2026-10-23", essaiJusquAu: null }, null).essaiJusquAu === null);
  check("membre de longue date saisie avec son ancienne arrivee : aucun essai",
        enregistrer({ isActive: true, arriveeLe: "2026-09-01", essaiJusquAu: null }, false).essaiJusquAu === null);
  check("une fin d'essai saisie est gardee, plus longue ou plus courte",
        enregistrer({ isActive: true, arriveeLe: null, essaiJusquAu: "2026-12-15" }, null).essaiJusquAu === "2026-12-15" &&
          enregistrer({ isActive: true, arriveeLe: null, essaiJusquAu: "2026-10-31" }, false).essaiJusquAu === "2026-10-31");
  check("fiche deja active dont on vide l'essai : reste vide (c'est la validation)",
        enregistrer({ isActive: true, arriveeLe: "2026-10-28", essaiJusquAu: null }, true).essaiJusquAu === null);
  check("fiche deja active sans arrivee ni essai : rien n'est invente",
        (() => { const v = enregistrer({ isActive: true, arriveeLe: null, essaiJusquAu: null }, true); return v.arriveeLe === null && v.essaiJusquAu === null; })());
  check("fiche inactive qui le reste, ou creee inactive : pas d'essai",
        enregistrer({ isActive: false, arriveeLe: null, essaiJusquAu: null }, false).essaiJusquAu === null &&
          enregistrer({ isActive: false, arriveeLe: null, essaiJusquAu: null }, null).essaiJusquAu === null);
  check("creee avec un depart : pas d'essai",
        enregistrer({ isActive: true, arriveeLe: null, essaiJusquAu: null, depart: "recalee" }, null).essaiJusquAu === null);
  check("arrivee absurde (9999-12-31) : pas d'essai, et rien ne leve",
        enregistrer({ isActive: true, arriveeLe: "9999-12-31", essaiJusquAu: null }, null).essaiJusquAu === null);
  {
    // Le garde-fou « essai avant l'arrivee » ne doit jamais se declencher sur l'essai pose d'office.
    let leve = false;
    try {
      enregistrer({ isActive: true, arriveeLe: "2026-11-30", essaiJusquAu: null }, false);
    } catch {
      leve = true;
    }
    check("l'essai pose d'office ne heurte jamais « essai avant l'arrivee »", !leve);
  }
}

console.log("");
console.log(ko === 0 ? "=> TOUT PASSE" : `=> ${ko} ECHEC(S)`);
process.exit(ko === 0 ? 0 : 1);
