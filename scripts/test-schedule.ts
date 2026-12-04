import {
  mondayOf,
  addDays,
  isoDayOfWeek,
  weekDates,
  slotOccursOn,
  resolveWeek,
  gridBounds,
  finEnMinutes,
  lundiDemande,
  aujourdHuiIci,
  estDateISO,
  programmeEnVigueur,
  intervalleEffectif,
  type SlotInput,
  type OverrideInput,
} from "@/lib/schedule/core";
import { geometrie, heureCourte, lignesDe, repartirEnCouloirs } from "@/lib/schedule/layout";

let ko = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "OK   " : "ECHEC"}  ${label}${detail ? "  " + detail : ""}`);
  if (!ok) ko++;
};

const slot = (p: Partial<SlotInput> & { id: number; dayOfWeek: number }): SlotInput => ({
  title: "Activite",
  description: null,
  startTime: "21:00",
  endTime: "22:00",
  category: "autre",
  intervalWeeks: 1,
  anchorDate: null,
  startsOn: null,
  endsOn: null,
  isActive: true,
  ...p,
});

console.log("DATES");
check("lundi ISO = 1, dimanche = 7", isoDayOfWeek("2026-09-14") === 1 && isoDayOfWeek("2026-09-20") === 7);
check("mondayOf depuis un mercredi", mondayOf("2026-09-16") === "2026-09-14");
check("mondayOf depuis un dimanche", mondayOf("2026-09-20") === "2026-09-14");
check("mondayOf un lundi est idempotent", mondayOf("2026-09-14") === "2026-09-14");
check("semaine = 7 jours consecutifs", weekDates("2026-09-14").join(",") === "2026-09-14,2026-09-15,2026-09-16,2026-09-17,2026-09-18,2026-09-19,2026-09-20");

// Changement d'heure en France : dimanche 25 octobre 2026 (heure d'hiver).
console.log("\nCHANGEMENT D'HEURE");
check("la semaine du passage a l'heure d'hiver reste de 7 jours",
      weekDates(mondayOf("2026-10-25")).length === 7);
check("la veille du changement reste le bon jour", isoDayOfWeek("2026-10-24") === 6, "samedi");
check("le lendemain aussi", isoDayOfWeek("2026-10-26") === 1, "lundi");
check("addDays traverse le changement sans decaler", addDays("2026-10-24", 2) === "2026-10-26");
// Et au passage a l'heure d'ete : dimanche 29 mars 2026.
check("idem au passage a l'heure d'ete", addDays("2026-03-28", 2) === "2026-03-30");
check("mondayOf autour du 29 mars", mondayOf("2026-03-29") === "2026-03-23");

console.log("\nRECURRENCE");
check("tous les lundis", slotOccursOn(slot({ id: 1, dayOfWeek: 1 }), "2026-09-14"));
check("pas un mardi", !slotOccursOn(slot({ id: 1, dayOfWeek: 1 }), "2026-09-15"));
check("creneau inactif ignore", !slotOccursOn(slot({ id: 1, dayOfWeek: 1, isActive: false }), "2026-09-14"));
check("avant startsOn : absent", !slotOccursOn(slot({ id: 1, dayOfWeek: 1, startsOn: "2026-09-21" }), "2026-09-14"));
check("apres endsOn : absent", !slotOccursOn(slot({ id: 1, dayOfWeek: 1, endsOn: "2026-09-07" }), "2026-09-14"));
check("dans les bornes : present", slotOccursOn(slot({ id: 1, dayOfWeek: 1, startsOn: "2026-09-01", endsOn: "2026-12-31" }), "2026-09-14"));

const quinzaine = slot({ id: 2, dayOfWeek: 1, intervalWeeks: 2, anchorDate: "2026-09-14" });
check("1 lundi sur 2 : semaine d'ancrage", slotOccursOn(quinzaine, "2026-09-14"));
check("1 lundi sur 2 : semaine suivante sautee", !slotOccursOn(quinzaine, "2026-09-21"));
check("1 lundi sur 2 : semaine +2", slotOccursOn(quinzaine, "2026-09-28"));
check("1 lundi sur 2 : semaine +3 sautee", !slotOccursOn(quinzaine, "2026-10-05"));
check("1 lundi sur 2 : avant l'ancrage, jamais", !slotOccursOn(quinzaine, "2026-09-07"));

const tiers = slot({ id: 3, dayOfWeek: 3, intervalWeeks: 3, anchorDate: "2026-09-16" });
check("1 mercredi sur 3 : +3 semaines", slotOccursOn(tiers, "2026-10-07"));
check("1 mercredi sur 3 : +1 semaine sautee", !slotOccursOn(tiers, "2026-09-23"));
check("intervalle sans ancrage : retombe sur toutes les semaines",
      slotOccursOn(slot({ id: 4, dayOfWeek: 1, intervalWeeks: 2 }), "2026-09-21"));

console.log("\nEXCEPTIONS");
const slots = [
  slot({ id: 10, dayOfWeek: 1, title: "Dressage", startTime: "21:00", category: "dressage" }),
  slot({ id: 11, dayOfWeek: 2, title: "Cross", startTime: "21:00", category: "saut" }),
];
const ov = (p: Partial<OverrideInput> & { id: number; date: string; action: OverrideInput["action"] }): OverrideInput => ({
  slotId: null, title: null, description: null, startTime: null, endTime: null,
  category: null, reason: null, ...p,
});

let semaine = resolveWeek("2026-09-14", slots, []);
check("semaine vierge : lundi = Dressage", semaine[0].occurrences[0]?.title === "Dressage");
check("semaine vierge : mardi = Cross", semaine[1].occurrences[0]?.title === "Cross");
check("mercredi vide", semaine[2].occurrences.length === 0);

semaine = resolveWeek("2026-09-14", slots, [
  ov({ id: 1, slotId: 10, date: "2026-09-14", action: "cancel", reason: "Maintenance serveur" }),
]);
check("annulation : l'occurrence reste visible", semaine[0].occurrences.length === 1);
check("annulation : marquee annulee", semaine[0].occurrences[0].cancelled === true);
check("annulation : motif conserve", semaine[0].occurrences[0].reason === "Maintenance serveur");

semaine = resolveWeek("2026-09-14", slots, [
  ov({ id: 2, slotId: 10, date: "2026-09-14", action: "replace", title: "Concours", startTime: "20:30", category: "evenement" }),
]);
check("remplacement : titre change", semaine[0].occurrences[0].title === "Concours");
check("remplacement : horaire change", semaine[0].occurrences[0].startTime === "20:30");
check("remplacement : marque modifie", semaine[0].occurrences[0].modified === true);

// L'exception ne doit toucher QUE sa semaine.
const suivante = resolveWeek("2026-09-21", slots, [
  ov({ id: 3, slotId: 10, date: "2026-09-14", action: "cancel" }),
]);
check("l'exception de la semaine precedente n'affecte pas la suivante",
      suivante[0].occurrences[0]?.title === "Dressage" && suivante[0].occurrences[0].cancelled === false);

semaine = resolveWeek("2026-09-14", slots, [
  ov({ id: 4, date: "2026-09-16", action: "add", title: "Soiree photo", startTime: "21:30", category: "tournage" }),
]);
check("ajout ponctuel place au bon jour", semaine[2].occurrences[0]?.title === "Soiree photo");
check("ajout ponctuel n'existe pas la semaine suivante",
      resolveWeek("2026-09-21", slots, [ov({ id: 4, date: "2026-09-16", action: "add", title: "Soiree photo" })])[2].occurrences.length === 0);

console.log("\nEVENEMENTS ET TRI");
semaine = resolveWeek("2026-09-14", slots, [], [
  { id: 1, slug: "gala", title: "Gala annuel", excerpt: null, startsAt: new Date(2026, 8, 14, 19, 30) },
]);
check("evenement mele au programme", semaine[0].occurrences.length === 2);
check("tri par horaire : 19:30 avant 21:00",
      semaine[0].occurrences[0].startTime === "19:30" && semaine[0].occurrences[1].startTime === "21:00");
check("evenement porte son slug", semaine[0].occurrences[0].eventSlug === "gala");

console.log("\nBORNES DE LA GRILLE");
check("bornes calculees sur le contenu", JSON.stringify(gridBounds(semaine)) === JSON.stringify({ start: 18, end: 23 }));
check("semaine vide : bornes de repli", JSON.stringify(gridBounds(resolveWeek("2026-09-14", [], []))) === JSON.stringify({ start: 18, end: 23 }));

console.log("\nPLACEMENT DANS LA GRILLE");
{
  const jour = (occ: { startTime: string; endTime: string | null }[]) =>
    resolveWeek(
      "2026-09-14",
      [],
      occ.map((o, i) =>
        ov({ id: 100 + i, date: "2026-09-14", action: "add", title: `A${i}`, startTime: o.startTime, endTime: o.endTime }),
      ),
    );

  const seules = jour([{ startTime: "21:00", endTime: "22:00" }]);
  check("une seule activite : un couloir", repartirEnCouloirs(seules[0].occurrences).nbCouloirs === 1);

  const cote = jour([
    { startTime: "21:00", endTime: "22:30" },
    { startTime: "22:00", endTime: "23:00" },
  ]);
  const c = repartirEnCouloirs(cote[0].occurrences);
  check("chevauchement : deux couloirs", c.nbCouloirs === 2);
  check("chevauchement : couloirs distincts", c.placees[0].couloir !== c.placees[1].couloir);

  const enchaine = jour([
    { startTime: "21:00", endTime: "22:00" },
    { startTime: "22:00", endTime: "23:00" },
  ]);
  const e = repartirEnCouloirs(enchaine[0].occurrences);
  check("activites qui s'enchainent : un seul couloir", e.nbCouloirs === 1);

  const trois = jour([
    { startTime: "21:00", endTime: "23:00" },
    { startTime: "21:30", endTime: "22:00" },
    { startTime: "21:30", endTime: "22:00" },
  ]);
  check("trois simultanees : trois couloirs", repartirEnCouloirs(trois[0].occurrences).nbCouloirs === 3);

  const g = geometrie(cote);
  check("premiere ligne pour la premiere heure", g.ligne(g.start * 60) === 1);
  check("une demi-heure vaut une ligne", g.ligne(g.start * 60 + 30) === 2);
  check("horaire avant la plage borne a la premiere ligne", g.ligne(0) === 1);
  check("horaire apres la plage reste visible", g.ligne(24 * 60) === g.lignes + 1);

  const courte = jour([{ startTime: "21:00", endTime: "21:30" }]);
  const gc = geometrie(courte);
  const l = lignesDe(courte[0].occurrences[0], gc);
  check("carte d'une demi-heure occupe deux lignes", l.fin - l.debut === 2);

  const sansFin = jour([{ startTime: "21:00", endTime: null }]);
  const gs = geometrie(sansFin);
  const ls = lignesDe(sansFin[0].occurrences[0], gs);
  check("sans horaire de fin : une heure reservee", ls.fin - ls.debut === 2);

  check("heure pleine sans minutes", heureCourte("21:00") === "21h");
  check("heure avec minutes", heureCourte("22:30") === "22h30");
}

console.log("");
console.log("SEMAINE DEMANDEE PAR URL");
// Une date de bonne forme qui ne designe aucun jour faisait lever mondayOf, et
// le visiteur recevait la page d'erreur au lieu du programme.
check("date impossible refusee", lundiDemande("2026-13-45") === null);
check("99e mois refuse", lundiDemande("9999-99-99") === null);
check("zeros refuses", lundiDemande("0000-00-00") === null);
check("30 fevrier refuse au lieu de glisser en mars", lundiDemande("2026-02-30") === null);
check("31 fevrier refuse", lundiDemande("2026-02-31") === null);
check("absent refuse", lundiDemande(undefined) === null && lundiDemande("") === null);
check("texte refuse", lundiDemande("la-semaine-prochaine") === null);
// Les deux bouts du calendrier : estDateISO les accepte, mais la semaine
// obtenue sort du domaine representable (« -000001-12 », « +010000-01 »).
check("semaine avant le calendrier refusee", lundiDemande("0000-01-01") === null);
check("semaine apres le calendrier refusee", lundiDemande("9999-12-31") === null);
check("date reelle acceptee, ramenee au lundi", lundiDemande("2026-09-16") === "2026-09-14");
check("un lundi reste lui-meme", lundiDemande("2026-09-14") === "2026-09-14");

console.log("");
console.log("SEANCES LONGUES ET PASSAGE DE MINUIT");
{
  const journee = (occ: { startTime: string; endTime: string | null }[]) =>
    resolveWeek(
      "2026-09-14",
      [],
      occ.map((o, i) =>
        ov({ id: 200 + i, date: "2026-09-14", action: "add", title: `L${i}`, startTime: o.startTime, endTime: o.endTime }),
      ),
    );

  // Les bornes ne regardaient que les debuts : un stage de 9h a 19h tenait dans
  // une grille qui s'arretait a 11h, et la carte mentait sur sa duree.
  const stage = journee([{ startTime: "09:00", endTime: "19:00" }]);
  check("un stage de 9h a 19h fait aller la grille jusqu'a 19h",
        gridBounds(stage).end === 19, JSON.stringify(gridBounds(stage)));
  const gStage = geometrie(stage);
  const lStage = lignesDe(stage[0].occurrences[0], gStage);
  check("la carte du stage couvre ses dix heures", lStage.fin - lStage.debut === 20);

  const finTardive = journee([{ startTime: "18:00", endTime: "22:30" }]);
  check("une fin a 22:30 fait afficher la ligne des 23h", gridBounds(finTardive).end === 23);

  // Fin avant debut = minuit franchi. Sans cela la duree etait negative : la
  // carte se reduisait a rien et le couloir se croyait libre.
  check("minuit franchi : la fin passe au lendemain", finEnMinutes("21:00", "00:30") === 1470);
  // La borne est STRICTE : une fin egale au debut vaut duree nulle, pas
  // vingt-quatre heures. Sinon « 00:00 - 00:00 » etirait la grille sur la
  // journee entiere.
  check("fin egale au debut : une heure, comme une fin absente",
        finEnMinutes("21:00", "21:00") === 1320);
  check("minuit a minuit ne prend pas la journee", finEnMinutes("00:00", "00:00") === 60);
  {
    const nulle = journee([{ startTime: "00:00", endTime: "00:00" }]);
    check("et la grille reste courte", geometrie(nulle).lignes <= 6,
          `${geometrie(nulle).lignes} lignes`);
  }
  check("sans fin : une heure reservee", finEnMinutes("09:00", null) === 600);
  check("fin normale inchangee", finEnMinutes("21:00", "22:00") === 1320);

  const nocturne = journee([
    { startTime: "21:00", endTime: "00:30" },
    { startTime: "21:30", endTime: "22:00" },
  ]);
  const couloirs = repartirEnCouloirs(nocturne[0].occurrences);
  check("une seance qui passe minuit garde son couloir", couloirs.nbCouloirs === 2,
        `${couloirs.nbCouloirs} couloir(s)`);
  check("les deux cartes ne sont pas dans le meme couloir",
        couloirs.placees[0].couloir !== couloirs.placees[1].couloir);
}

console.log("");
console.log("QUEL JOUR SOMMES-NOUS");
// Le jour courant se lit dans le fuseau du club, pas en UTC. Entre minuit et
// 2 h du matin l'UTC est encore la veille, et le site servait alors par defaut
// la semaine ecoulee sans que rien ne le signale.
check("lundi 1h30 a Paris, heure d'ete : c'est bien lundi",
      aujourdHuiIci(new Date("2026-09-13T23:30:00Z")) === "2026-09-14",
      aujourdHuiIci(new Date("2026-09-13T23:30:00Z")));
check("dimanche 23h a Paris : c'est encore dimanche",
      aujourdHuiIci(new Date("2026-09-13T21:00:00Z")) === "2026-09-13");
check("lundi 0h30 a Paris, heure d'hiver : c'est bien lundi",
      aujourdHuiIci(new Date("2026-01-11T23:30:00Z")) === "2026-01-12");
check("dimanche 23h30 a Paris, heure d'hiver : c'est encore dimanche",
      aujourdHuiIci(new Date("2026-01-11T22:30:00Z")) === "2026-01-11");
check("le format reste celui de tout le module", estDateISO(aujourdHuiIci()));
check("la semaine par defaut est celle du jour vecu ici",
      mondayOf(aujourdHuiIci(new Date("2026-09-13T23:30:00Z"))) === "2026-09-14");

console.log("\nPROGRAMME EN VIGUEUR (page recrutement)");
{
  const jour = "2026-09-16";
  const p = programmeEnVigueur(
    [
      slot({ id: 1, dayOfWeek: 3, startTime: "22:00", title: "Tard" }),
      slot({ id: 2, dayOfWeek: 3, startTime: "21:00", title: "Tot" }),
      slot({ id: 3, dayOfWeek: 1, isActive: false }),
      slot({ id: 4, dayOfWeek: 2, endsOn: "2026-09-15" }),
      slot({ id: 5, dayOfWeek: 4, startsOn: "2026-09-17" }),
      slot({ id: 6, dayOfWeek: 5, endsOn: jour, startsOn: jour }),
      slot({ id: 7, dayOfWeek: 7, intervalWeeks: 2, anchorDate: "2026-09-21" }),
    ],
    jour,
  );
  const ids = (d: number) => p[d - 1].creneaux.map((c) => c.id).join(",");
  check("toujours sept jours, du lundi au dimanche",
        p.length === 7 && p.map((j) => j.dayOfWeek).join("") === "1234567");
  check("les creneaux d'un jour sont tries par heure", ids(3) === "2,1", ids(3));
  check("un creneau au repos n'y figure pas", ids(1) === "");
  check("un creneau termine hier n'y figure pas", ids(2) === "");
  check("un creneau dont la premiere seance est demain y figure deja", ids(4) === "5", ids(4));
  check("des bornes qui n'enferment aucun vendredi : aucune seance, absent", ids(5) === "", ids(5));
  check("un jour sans creneau reste present, vide", p[5].creneaux.length === 0);
  check("une semaine sur deux figure au programme, meme hors de sa semaine", ids(7) === "7");
  check("sans creneau du tout : sept jours vides, pas une liste vide",
        programmeEnVigueur([], jour).every((j) => j.creneaux.length === 0) &&
        programmeEnVigueur([], jour).length === 7);
}
{
  // Deplacement fait comme le veut AGENTS.md : « Jusqu'au » sur l'ancien creneau,
  // nouveau creneau a partir de sa premiere seance. Consulte entre les deux.
  const deplace = programmeEnVigueur(
    [
      slot({ id: 1, dayOfWeek: 1, title: "Dressage", endsOn: "2026-09-14" }),
      slot({ id: 2, dayOfWeek: 4, title: "Dressage", startsOn: "2026-09-17" }),
      slot({ id: 3, dayOfWeek: 2, title: "Cross", endsOn: "2026-09-20" }),
      slot({ id: 4, dayOfWeek: 5, startsOn: "2026-10-09" }),
    ],
    "2026-09-16",
  );
  const n = (d: number) => deplace[d - 1].creneaux.length;
  check("deplacement : l'ancien lundi a eu sa derniere seance, il disparait", n(1) === 0);
  check("deplacement : le nouveau jeudi est annonce la veille de sa premiere seance", n(4) === 1);
  check("une fin posee apres la derniere seance n'entretient pas l'activite", n(2) === 0);
  check("un creneau qui ne commence que dans trois semaines n'y figure pas", n(5) === 0);
}
check("intervalle sans ancre ni debut : chaque semaine, comme la grille",
      intervalleEffectif(slot({ id: 1, dayOfWeek: 7, intervalWeeks: 2 })) === 1);
check("intervalle avec une date de debut : une semaine sur 2",
      intervalleEffectif(slot({ id: 1, dayOfWeek: 7, intervalWeeks: 2, startsOn: "2026-09-13" })) === 2);
check("intervalle avec une semaine de reference : une semaine sur 3",
      intervalleEffectif(slot({ id: 1, dayOfWeek: 7, intervalWeeks: 3, anchorDate: "2026-09-13" })) === 3);
check("intervalle nul ou absurde : chaque semaine",
      intervalleEffectif(slot({ id: 1, dayOfWeek: 7, intervalWeeks: 0, anchorDate: "2026-09-13" })) === 1);
{
  // Ce que montre la grille et ce qu'annonce le programme doivent concorder.
  const sansAncre = slot({ id: 9, dayOfWeek: 7, intervalWeeks: 2 });
  const dimanches = ["2026-09-20", "2026-09-27", "2026-10-04"];
  check("sans ancre, la grille montre chaque dimanche ET le programme n'annonce pas « une semaine sur 2 »",
        dimanches.every((d) => slotOccursOn(sansAncre, d)) && intervalleEffectif(sansAncre) === 1);
}

console.log("");
console.log(ko === 0 ? "=> TOUT PASSE" : `=> ${ko} ECHEC(S)`);
process.exit(ko === 0 ? 0 : 1);
