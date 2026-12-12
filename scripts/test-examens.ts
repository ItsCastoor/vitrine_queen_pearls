import {
  APPRECIATIONS,
  RESULTATS,
  arrondirSansFranchir,
  bilanDeLaGrille,
  estResultat,
  formaterNote,
  formaterPoints,
  libelleDuResultat,
  lireAppreciation,
  lireNoteManuelle,
  lireResultat,
  niveauAPasser,
  niveauApresValidation,
  verifierResultat,
} from "@/lib/examens/core";
import {
  MODELES_DIPLOME,
  TAILLE_MIN,
  TAILLE_TEXTE,
  ajusterTexte,
  dateDuDiplome,
  dateEnToutesLettres,
  hautDuTexte,
  largeurDuTexte,
  nomAltere,
  nomImprimable,
} from "@/lib/examens/diplome-modele";
import { sansSecret } from "@/lib/discord/secret";
import { ETAT_INITIAL, lireNotes, refusAvecSaisie, saisieDuFormulaire } from "@/lib/examens/saisie";
import { GRILLES, enDeuxColonnes, grillePourNiveau } from "@/lib/examens/grille";
import { LARGEURS_MILLIEMES } from "@/lib/examens/largeurs-cormorant";
import { IDS_NIVEAUX } from "@/lib/niveaux";
import { envoyerDiplome, messageDuDiplome, nomDuFichier, type DependancesDiplome } from "@/lib/discord/diplomes";
import { MESSAGES_ERREUR, MESSAGES_OK } from "@/lib/examens/messages";
import { messageDe } from "@/lib/messages";
import { readFileSync } from "node:fs";

/**
 * Tests des examens : barème, grille, résultat, passage de niveau, mise en page du diplôme.
 * `npm run test:examens`. Sans base ni réseau.
 */

let ko = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "OK   " : "ECHEC"}  ${label}${detail ? "  " + detail : ""}`);
  if (!ok) ko++;
};
const memes = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const lignes = (...notes: Array<string | null>) => notes.map((rating) => ({ rating }));
const repete = (n: number, rating: string | null) => Array.from({ length: n }, () => ({ rating }));

console.log("BAREME");
check("trois appréciations : 1 / 0,5 / 0", memes(APPRECIATIONS.map((a) => a.valeur), ["1", "0,5", "0"]));
check("demi-points : 2 / 1 / 0", memes(APPRECIATIONS.map((a) => a.points), [2, 1, 0]));
check("une valeur inconnue vaut « non noté »", lireAppreciation("excellent") === null && lireAppreciation("") === null && lireAppreciation(undefined) === null && lireAppreciation("acquis") === "acquis");
check("« constructor » n'est pas une appréciation", lireAppreciation("constructor") === null);
{
  const b = bilanDeLaGrille(lignes("acquis", "acquis", "en_cours", "non_maitrise"));
  check("4 lignes : 5 demi-points sur 8", b.lignes === 4 && b.points === 5 && b.maximum === 8);
  check("note sur 20 : 5/8 × 20 = 12,5", b.noteSur20 === 12.5 && b.atteint10 && b.complet);
}
{
  const b = bilanDeLaGrille(lignes("acquis", "non_maitrise"));
  check("1 acquis, 1 raté : exactement 10/20, et c'est validé (« dès 10 »)", b.noteSur20 === 10 && b.atteint10);
}
{
  const b = bilanDeLaGrille(lignes("acquis", "en_cours", "non_maitrise"));
  check("3 lignes : 3/6 → 10/20 pile", b.noteSur20 === 10 && b.atteint10);
  const c = bilanDeLaGrille(lignes("en_cours", "en_cours", "non_maitrise"));
  check("2 « en cours » sur 3 : 6,7/20, sous la barre", c.noteSur20 === 6.7 && !c.atteint10);
}
{
  // 20 lignes : 19 demi-points sur 40 = 9,5 ; 39/80 etc. Le cas qui compte : un arrondi qui franchirait 10.
  const lot = [...repete(99, "acquis"), ...repete(1, "non_maitrise")];
  check("99 acquis sur 100 : 19,8", bilanDeLaGrille(lot).noteSur20 === 19.8);
  const justeSous = [...repete(49, "acquis"), ...repete(1, "en_cours"), ...repete(50, "non_maitrise")];
  // 98 + 1 = 99 demi-points sur 200 → 9,9
  const b = bilanDeLaGrille(justeSous);
  check("99 demi-points sur 200 : 9,9, pas validé", b.noteSur20 === 9.9 && !b.atteint10);
}
{
  // 399 demi-points sur 800 (400 lignes) = 9,975 → l'arrondi naïf dirait 10,0 alors que c'est refusé.
  const lot = [...repete(199, "acquis"), ...repete(1, "en_cours"), ...repete(200, "non_maitrise")];
  const b = bilanDeLaGrille(lot);
  check("9,975 exact : refusé ET jamais affiché « 10 »", !b.atteint10 && b.noteSur20 === 9.9, `affiché ${b.noteSur20}`);
  check("arrondi qui ne franchit pas 10", arrondirSansFranchir(9.96) === 9.9 && arrondirSansFranchir(10) === 10 && arrondirSansFranchir(10.04) === 10);
  check("arrondi qui ne franchit pas 20", arrondirSansFranchir(19.97) === 19.9 && arrondirSansFranchir(20) === 20);
  check("arrondi ordinaire", arrondirSansFranchir(12.34) === 12.3 && arrondirSansFranchir(12.35) === 12.4 && arrondirSansFranchir(0) === 0);
}
{
  const vide = bilanDeLaGrille([]);
  check("grille vide : pas de note, pas « complète », pas validée", vide.noteSur20 === null && !vide.complet && !vide.atteint10);
  const partiel = bilanDeLaGrille(lignes("acquis", null, null, null));
  check("note provisoire tant que tout n'est pas noté", !partiel.complet && partiel.notees === 1 && partiel.noteSur20 === 5);
  check("une ligne non notée compte zéro dans la note provisoire, pas dans le nombre de notées", partiel.points === 2 && partiel.maximum === 8);
  const tout = bilanDeLaGrille(repete(5, "acquis"));
  check("tout acquis : 20/20", tout.noteSur20 === 20 && tout.atteint10 && tout.complet);
  const rien = bilanDeLaGrille(repete(5, "non_maitrise"));
  check("tout raté : 0/20, complet mais pas validé", rien.noteSur20 === 0 && rien.complet && !rien.atteint10);
  check("une valeur de formulaire inconnue compte « non noté »", bilanDeLaGrille(lignes("n'importe quoi")).notees === 0);
}
check("format français : virgule", formaterNote(12.5) === "12,5" && formaterNote(10) === "10" && formaterNote(null) === "—");
check("points : demi-point en « ,5 »", formaterPoints(5) === "2,5" && formaterPoints(4) === "2" && formaterPoints(0) === "0");

console.log("");
console.log("RESULTAT : CE QU'IL A LE DROIT D'ÊTRE");
const examen = (notes: Array<string | null>) => ({ avecGrille: true, lignes: lignes(...notes), noteManuelleDixiemes: null });
{
  check("« validé » avec 12,5/20 et tout noté : accepté", verifierResultat("valide", examen(["acquis", "acquis", "en_cours", "non_maitrise"])).ok);
  const v = verifierResultat("valide", examen(["acquis", "acquis", null, "non_maitrise"]));
  check("« validé » avec une ligne non notée : refusé « incomplet » (même si la note y est)", !v.ok && v.motif === "incomplet");
  const w = verifierResultat("valide", examen(["en_cours", "non_maitrise", "non_maitrise"]));
  check("« validé » sous 10/20 : refusé « note-insuffisante »", !w.ok && w.motif === "note-insuffisante");
  const g = verifierResultat("valide", examen([]));
  check("« validé » sur une grille vide : refusé « grille-vide »", !g.ok && g.motif === "grille-vide");
  check("« à retravailler » n'est jamais refusé, même incomplet", verifierResultat("a_retravailler", examen([null, null])).ok);
  check("« nouvelle évaluation » non plus, même avec 20/20", verifierResultat("nouvelle_evaluation", examen(["acquis"])).ok);
  check("« à retravailler » alors que la note passerait : décision de l'évaluatrice, acceptée", verifierResultat("a_retravailler", examen(["acquis", "acquis"])).ok);
  check("en cours (pas de résultat) : toujours permis", verifierResultat(null, examen([null])).ok);
}
{
  const reprise = (dixiemes: number | null) => ({ avecGrille: false, lignes: [], noteManuelleDixiemes: dixiemes });
  check("reprise sans grille, sans note : « validé » accepté (l'évaluatrice atteste)", verifierResultat("valide", reprise(null)).ok);
  check("reprise avec 14/20 : accepté", verifierResultat("valide", reprise(140)).ok);
  check("reprise avec exactement 10/20 : accepté", verifierResultat("valide", reprise(100)).ok);
  const v = verifierResultat("valide", reprise(99));
  check("reprise avec 9,9/20 : refusé, la note contredit le verdict", !v.ok && v.motif === "note-insuffisante");
}
{
  check("résultats connus", memes(RESULTATS.map((r) => r.id), ["valide", "a_retravailler", "nouvelle_evaluation"]));
  check("résultat inconnu ou vide : en cours", lireResultat("") === null && lireResultat("reussi") === null && lireResultat(null) === null && lireResultat("valide") === "valide");
  check("« constructor » n'est pas un résultat", !estResultat("constructor") && lireResultat("constructor") === null);
  check("libellés", libelleDuResultat("valide") === "Validé" && libelleDuResultat(null) === "En cours" && libelleDuResultat("nouvelle_evaluation") === "Nouvelle évaluation");
}

console.log("");
console.log("NOTE SAISIE A LA MAIN");
{
  const n = (v: unknown) => lireNoteManuelle(v);
  check("virgule ou point", memes(n("14,5"), { ok: true, dixiemes: 145 }) && memes(n("14.5"), { ok: true, dixiemes: 145 }));
  check("entier, zéro et vingt", memes(n("12"), { ok: true, dixiemes: 120 }) && memes(n("0"), { ok: true, dixiemes: 0 }) && memes(n("20"), { ok: true, dixiemes: 200 }));
  check("vide, espaces, null : pas de note", memes(n(""), { ok: true, dixiemes: null }) && memes(n("  "), { ok: true, dixiemes: null }) && memes(n(null), { ok: true, dixiemes: null }) && memes(n(undefined), { ok: true, dixiemes: null }));
  check("hors de 0 à 20 : refusé", !n("21").ok && !n("20,5").ok && !n("-1").ok && !n("100").ok);
  check("illisible : refusé", !n("douze").ok && !n("1e1").ok && !n("12,345").ok && !n("1,2,3").ok && !n("Infinity").ok);
  check("deux décimales arrondies au dixième supérieur à la moitié", memes(n("12,25"), { ok: true, dixiemes: 123 }) && memes(n("12,24"), { ok: true, dixiemes: 122 }));
  // L'arrondi ne franchit jamais 10 ni 20 : 9,96 ne devient pas « suffisant » (constaté en revue).
  check("9,95 / 9,96 / 9,99 restent sous 10 (9,9)", [n("9,95"), n("9.96"), n("9,99")].every((r) => memes(r, { ok: true, dixiemes: 99 })));
  check("9,94 : 9,9 aussi, et 10,00 / 10,04 / 10,05 : 10,0", memes(n("9,94"), { ok: true, dixiemes: 99 }) && memes(n("10"), { ok: true, dixiemes: 100 }) && memes(n("10,04"), { ok: true, dixiemes: 100 }) && memes(n("10,05"), { ok: true, dixiemes: 101 }));
  check("19,96 / 19,99 restent sous 20 (19,9), 20,00 vaut 20", memes(n("19,96"), { ok: true, dixiemes: 199 }) && memes(n("19,99"), { ok: true, dixiemes: 199 }) && memes(n("20,00"), { ok: true, dixiemes: 200 }) && !n("20,01").ok);
  const lue = n("9,96");
  check("« validé » avec 9,96 en reprise : refusé, la note contredit le verdict",
    lue.ok && lue.dixiemes !== null && !verifierResultat("valide", { avecGrille: false, lignes: [], noteManuelleDixiemes: lue.dixiemes }).ok);
}

console.log("");
console.log("GRILLES PAR NIVEAU");
{
  const GRILLE_DU_CLUB = grillePourNiveau("debutant") ?? [];
  check("la grille des Débutants existe", GRILLE_DU_CLUB.length > 0);
  check("un niveau sans grille déclarée n'en reçoit jamais une autre : null, et deux niveaux ne partagent jamais la même grille",
        IDS_NIVEAUX.every((n) => (n in GRILLES ? grillePourNiveau(n) === GRILLES[n] : grillePourNiveau(n) === null)) &&
          new Set(Object.values(GRILLES)).size === Object.keys(GRILLES).length);
  check("niveau inconnu, vide, hérité d'un objet : aucune grille", grillePourNiveau("expert") === null && grillePourNiveau("") === null && grillePourNiveau(null) === null && grillePourNiveau("constructor") === null && grillePourNiveau("__proto__") === null);
  check("seuls des niveaux connus ont une grille", Object.keys(GRILLES).every((n) => IDS_NIVEAUX.includes(n as (typeof IDS_NIVEAUX)[number])));
  check("chaque grille déclarée est numérotée de 1 à N, sans trou ni doublon, bases avant figures",
        Object.values(GRILLES).every((g) => !g || (g.every((l, i) => l.numero === i + 1) && g.findIndex((l) => l.kind === "figure") >= g.filter((l) => l.kind === "base").length)));
  const bases = GRILLE_DU_CLUB.filter((l) => l.kind === "base").map((l) => l.label);
  const figures = GRILLE_DU_CLUB.filter((l) => l.kind === "figure").map((l) => l.label);
  const [gauche, droite] = enDeuxColonnes(figures);

  check("23 lignes : 3 bases et 20 figures", GRILLE_DU_CLUB.length === 23 && bases.length === 3 && figures.length === 20);
  check("numérotées de 1 à 23 dans l'ordre du document", GRILLE_DU_CLUB.every((l, i) => l.numero === i + 1));
  check("les bases, mot pour mot", memes(bases, ["Soins chevaux + mise des points", "Lignes de la Halles", "Installation en “E”"]));
  check("figures : dix à gauche, dix à droite", gauche.length === 10 && droite.length === 10);
  check("colonne de gauche, du haut en bas", memes(gauche, ["Diagonale", "Volte", "Volte Arrière", "Volte en I, Abeille, Orbite", "Jet avant + Arrière", "Volte en Jet", "Infini", "Destiné", "Bobine", "Strike"]));
  check("colonne de droite, du haut en bas", memes(droite, ["Pic", "Clef", "S", "Boucle", "Retraite", "Brume", "Poil", "Doubler", "Volte Doubler", "Volte en clef"]));
  check("aucun libellé en double ni vide", new Set(GRILLE_DU_CLUB.map((l) => l.label)).size === 23 && GRILLE_DU_CLUB.every((l) => l.label === l.label.trim() && l.label !== ""));
  check("une liste impaire : la première colonne reçoit la ligne de trop", memes(enDeuxColonnes([1, 2, 3]), [[1, 2], [3]]) && memes(enDeuxColonnes([]), [[], []]));
  check("la grille et la note ne dépendent pas du Dictionnaire",
        ["lib/examens/grille.ts", "lib/examens/core.ts", "lib/examens/queries.ts"].every((f) => !/from "@\/lib\/dictionnaire|figures\b.*schema/.test(readFileSync(f, "utf8"))));

  // La note d'une grille complète de 23 lignes, ramenée sur 20 : jamais de 10 de complaisance.
  const toutes = (n: number, rating: string | null) => repete(n, rating);
  check("23 « acquis » : 20/20", bilanDeLaGrille(toutes(23, "acquis")).noteSur20 === 20);
  check("23 « en cours » : 10/20 pile, atteint", (() => { const b = bilanDeLaGrille(toutes(23, "en_cours")); return b.noteSur20 === 10 && b.atteint10 && b.complet; })());
  check("11 acquis et 12 « pas maîtrisé » : 9,6, sous 10", (() => { const b = bilanDeLaGrille([...toutes(11, "acquis"), ...toutes(12, "non_maitrise")]); return b.noteSur20 === 9.6 && !b.atteint10; })());
  check("12 acquis et 11 « pas maîtrisé » : 10,4, atteint", (() => { const b = bilanDeLaGrille([...toutes(12, "acquis"), ...toutes(11, "non_maitrise")]); return b.noteSur20 === 10.4 && b.atteint10; })());
  check("22 acquis et 1 « en cours » : 19,6, jamais 20", (() => { const b = bilanDeLaGrille([...toutes(22, "acquis"), ...toutes(1, "en_cours")]); return b.noteSur20 === 19.6; })());
  check("grille entière mais non cochée : pas de note, pas de validation",
        (() => { const b = bilanDeLaGrille(toutes(23, null)); const v = verifierResultat("valide", { avecGrille: true, lignes: toutes(23, null), noteManuelleDixiemes: null }); return b.notees === 0 && !b.complet && !v.ok && v.motif === "incomplet"; })());
}

console.log("");
console.log("APPRECIATIONS DU FORMULAIRE");
{
  const fd = new FormData();
  fd.append("note-1", "acquis");
  fd.append("note-2", "en_cours");
  fd.append("note-3", "");
  fd.append("note-4", "excellent");
  fd.append("note-0", "acquis");
  fd.append("note-1000", "acquis");
  fd.append("note-abc", "acquis");
  fd.append("note-5", new Blob(["x"]), "x.txt");
  fd.append("autre", "acquis");
  const n = lireNotes(fd);
  check("une case cochée est lue, par numéro de ligne", n.get(1) === "acquis" && n.get(2) === "en_cours");
  check("une case décochée (valeur vide) ou une valeur inconnue vaut « non noté »", n.get(3) === null && n.get(4) === null && n.has(3) && n.has(4));
  check("numéro 0, numéro à quatre chiffres, clé non numérique, fichier, autre champ : ignorés", !n.has(0) && !n.has(1000) && !n.has(5) && n.size === 4);
}

console.log("");
console.log("PASSAGE DE NIVEAU");
{
  check("débutant validé : devient intermédiaire", niveauApresValidation("debutant", "debutant") === "intermediaire");
  check("intermédiaire validé : devient avancé", niveauApresValidation("intermediaire", "intermediaire") === "avance");
  check("avancé validé : reste avancé (rien au-dessus)", niveauApresValidation("avance", "avance") === "avance");
  check("fiche sans niveau qui valide le débutant : intermédiaire", niveauApresValidation(null, "debutant") === "intermediaire");
  check("jamais de baisse : un examen débutant refait par une avancée la laisse avancée", niveauApresValidation("avance", "debutant") === "avance");
  check("jamais de baisse : une intermédiaire qui reprend l'examen débutant reste intermédiaire", niveauApresValidation("intermediaire", "debutant") === "intermediaire");
  check("reprise d'un diplôme avancé sur une fiche débutante : elle devient avancée", niveauApresValidation("debutant", "avance") === "avance");
  check("niveau de fiche illisible : traité comme absent", niveauApresValidation("expert", "debutant") === "intermediaire");
  check("niveau proposé pour un nouvel examen : celui de la fiche", niveauAPasser("intermediaire") === "intermediaire" && niveauAPasser(null) === "debutant" && niveauAPasser("expert") === "debutant");
}

console.log("");
console.log("DIPLOME : MISE EN PAGE");
{
  check("date JJ/MM/AAAA", dateDuDiplome("2026-07-07") === "07/07/2026" && dateDuDiplome("2026-12-31") === "31/12/2026");
  check("date illisible : rien", dateDuDiplome("7 juillet") === "" && dateDuDiplome("") === "" && dateDuDiplome("2026-7-7") === "");
  check("date en toutes lettres", dateEnToutesLettres("2026-07-07") === "7 juillet 2026" && dateEnToutesLettres("2026-02-01") === "1er février 2026" && dateEnToutesLettres("2026-02-11") === "11 février 2026" && dateEnToutesLettres("2026-12-25") === "25 décembre 2026");
  check("mois impossible : rien, jamais « undefined »", dateEnToutesLettres("2026-13-01") === "" && dateEnToutesLettres("2026-00-01") === "");

  check("nom ordinaire gardé", nomImprimable("Lyra Silverwood") === "Lyra Silverwood");
  check("accents et apostrophes gardés", nomImprimable("Éloïse d'Aubigné-Roy") === "Éloïse d'Aubigné-Roy");
  check("lettres décoratives Unicode ramenées aux lettres ordinaires", nomImprimable("ℳ𝒾𝓈𝓀𝒾𝓃 𝒢𝓇𝒶𝓎𝓌𝑒𝑒𝓀") === "Miskin Grayweek");
  check("emojis et symboles retirés (la police n'a pas ces glyphes)", nomImprimable("Lyra ✨🦄 Silverwood") === "Lyra Silverwood");
  check("grec et cyrillique retirés", nomImprimable("Лира Lyra") === "Lyra");
  check("espaces multiples ramenés à un seul, bords retirés", nomImprimable("  Lyra    Silverwood  ") === "Lyra Silverwood");
  check("nom borné à 60 caractères", nomImprimable("a".repeat(200)).length === 60);
  check("vide, null, undefined : chaîne vide, sans lever", nomImprimable("") === "" && nomImprimable(null) === "" && nomImprimable(undefined) === "");
  check("un nom fait de symboles seuls : vide", nomImprimable("✨✨✨") === "");
  check("sans lettre ni chiffre : vide (« Лира-Ева » ne laisse qu'un tiret)", nomImprimable("Лира-Ева") === "" && nomImprimable("-") === "" && nomImprimable(" . ") === "" && nomImprimable("'") === "" && nomImprimable("Анна (…)") === "");
  check("un chiffre ou une lettre suffit", nomImprimable("Лира 2") === "2" && nomImprimable("Лира-Eva") === "-Eva");
  check("tirets de toute sorte et séparateurs : jamais collés (« AnneSophie »)",
    nomImprimable("Anne\u2013Sophie") === "Anne-Sophie" && nomImprimable("Anne\u2014Sophie") === "Anne-Sophie" && nomImprimable("Anne\u2011Sophie") === "Anne-Sophie"
    && nomImprimable("Lyra/Silverwood") === "Lyra Silverwood" && nomImprimable("Lyra_Silverwood") === "Lyra Silverwood" && nomImprimable("Lyra|Silverwood") === "Lyra Silverwood"
    && nomImprimable("Lyra\tSilverwood") === "Lyra Silverwood");
  check("une lettre latine ABSENTE de la police est ramenée à sa base ou retirée, jamais envoyée à Internet",
    nomImprimable("Çağla Şen") === "Çagla Sen" && nomImprimable("Łukasz") === "Lukasz" && nomImprimable("Žofia Đorđe") === "Zofia Dorde" && nomImprimable("Ꙩ Lyra") === "Lyra");
  check("toute lettre imprimée est dans la table de la police", ["Łucja Şeyma", "Błażej Ćwik", "Ørjan Æsa Ñandú", "Œuvre ı"].every((n) => Array.from(nomImprimable(n)).every((c) => LARGEURS_MILLIEMES[c.codePointAt(0)!] !== undefined)));
  check("nomAltere : faux pour un nom fidèle, vrai si une lettre manque, si le nom est tronqué ou vide",
    !nomAltere("Éloïse d'Aubigné-Roy") && !nomAltere("ℳ𝒾𝓈𝓀𝒾𝓃") && !nomAltere("  Lyra    Silverwood ") && nomAltere("Łukasz") && nomAltere("Çağla") && nomAltere("a".repeat(80)) && nomAltere("Лира"));

  const court = ajusterTexte("Lyra", 213);
  check("nom court : taille de départ, texte intact", court.taille === TAILLE_TEXTE && court.texte === "Lyra");
  const moyen = ajusterTexte("Éloïse d'Aubigné-Roy", 213);
  check("nom moyen : la taille baisse, le texte reste entier", moyen.taille < TAILLE_TEXTE && moyen.taille >= TAILLE_MIN && moyen.texte === "Éloïse d'Aubigné-Roy");
  const long = ajusterTexte("Anne-Sophie de Montmorency-Laval-Castelnau", 213);
  check("nom trop long : taille minimale puis troncature avec « … »", long.taille === TAILLE_MIN && long.texte.endsWith("…") && long.texte.length < 42);
  for (const nom of ["Lyra Silverwood", "Éloïse d'Aubigné-Roy", "Anne-Sophie de Montmorency-Laval-Castelnau", "WWWWWWWWWWWWWWWWWWWW", "iiiiiiiiiiiiiiiiiiiiiiiiiiii"]) {
    for (const larg of [169, 170, 213, 233]) {
      const a = ajusterTexte(nom, larg);
      check(`« ${nom.slice(0, 18)}… » dans ${larg} px : le texte écrit tient`, largeurDuTexte(a.texte, a.taille) <= larg, `${Math.round(largeurDuTexte(a.texte, a.taille))} px`);
    }
  }
  check("largeur mesurée : plus de caractères, plus large", largeurDuTexte("abcdef", 34) > largeurDuTexte("abc", 34));
  check("largeur proportionnelle à la taille", Math.abs(largeurDuTexte("Lyra", 40) - 2 * largeurDuTexte("Lyra", 20)) < 1e-9);
  check("un « i » est plus étroit qu'un « W »", largeurDuTexte("i", 34) < largeurDuTexte("W", 34));
  check("un caractère hors table (latin étendu B) prend une largeur moyenne, sans lever", largeurDuTexte("Ǆ", 34) > 0);
  check("chaîne vide : largeur nulle", largeurDuTexte("", 34) === 0);
  check("la ligne de base du texte tombe sur celle du texte voisin", hautDuTexte(439, 34) === Math.round(439 - 0.8185 * 34));
  check("plus la taille est grande, plus le haut remonte", hautDuTexte(439, 20) > hautDuTexte(439, 34));

  for (const niv of IDS_NIVEAUX) {
    const m = MODELES_DIPLOME[niv];
    check(`${niv} : cadres dans l'image`, m.date.x + m.date.largeur <= m.largeur && m.nom.x + m.nom.largeur <= m.largeur && m.date.base < m.hauteur && m.nom.base < m.hauteur);
    check(`${niv} : les pointillés effacés sont dans l'image`, m.pointilles.every((p) => p.x0 >= 0 && p.y0 >= 0 && p.x1 < m.largeur && p.y1 < m.hauteur && p.x0 <= p.x1 && p.y0 <= p.y1));
    check(`${niv} : la date est au-dessus du nom`, m.date.base < m.nom.base);
    check(`${niv} : le cadre du nom ne mord pas sur la virgule qui suit`, m.nom.x + m.nom.largeur <= Math.max(...m.pointilles.map((p) => p.x1)) + 20);
  }
}

console.log("");
console.log("SAISIE RENVOYEE AVEC UN REFUS");
{
  const f = new FormData();
  f.append("id", "7");
  f.append("date", "2026-12-12");
  f.append("observations", "a\r\nb\r\n" + "x".repeat(4990));
  f.append("note-12", "acquis");
  f.append("note-13", "");
  f.append("resultat", "valide");
  f.append("pirate", "<script>");
  f.append("note-abc", "acquis");
  f.append("fichier", new Blob(["x"]), "x.txt");
  const s = saisieDuFormulaire(f);
  check("seuls les champs connus reviennent (ni id, ni clé inconnue, ni fichier)", memes(Object.keys(s).sort(), ["date", "note-12", "note-13", "observations", "resultat"]));
  check("« Non noté » (valeur vide) revient aussi", s["note-13"] === "" && s["note-12"] === "acquis");
  check("CRLF compté comme un seul caractère avant de borner : rien de perdu à 4 992 caractères", s.observations.length === 4994 && !s.observations.includes("\r") && s.observations.endsWith("x".repeat(4990)));
  const long = new FormData();
  long.append("observations", "y".repeat(9000));
  check("bornée à 5 000 caractères", saisieDuFormulaire(long).observations.length === 5000);
  const r = refusAvecSaisie(ETAT_INITIAL, "date", f);
  check("un refus : le code, la saisie, un essai de plus (la clé qui remonte le formulaire)", r.erreur === "date" && r.essai === 1 && r.saisie?.date === "2026-12-12" && refusAvecSaisie(r, "note", f).essai === 2);
  check("l'état initial est vide et sans refus", ETAT_INITIAL.erreur === null && ETAT_INITIAL.essai === 0 && ETAT_INITIAL.saisie === null);
}

console.log("");
console.log("MESSAGES : CHAQUE CODE A SA PHRASE");
{
  const actions = readFileSync("app/admin/(panel)/examens/actions.ts", "utf8");
  // Les codes écrits en toutes lettres dans les actions, plus les motifs que les requêtes peuvent rendre.
  const erreurs = new Set<string>([
    ...actions.matchAll(/refuser\([^,()]+(?:\([^)]*\))?,\s*"([a-z-]+)"\)/g),
    ...actions.matchAll(/\brefus\("([a-z-]+)"\)/g),
    ...actions.matchAll(/code: "([a-z-]+)"/g),
  ].map((m) => m[1]));
  for (const m of ["introuvable", "verrouille", "non-valide", "deja-ouvert", "envoi-en-cours", "nom-imprimable", "deja-envoye", "incomplet", "note-insuffisante", "grille-vide", "grille-absente", "fiche",
                   "diplome-configuration", "diplome-permission", "diplome-sans-fichier", "diplome-echec", "diplome-image", "base"]) erreurs.add(m);
  const sansPhrase = [...erreurs].filter((c) => !messageDe(MESSAGES_ERREUR, c));
  check("chaque code d'erreur des actions a sa phrase", sansPhrase.length === 0, sansPhrase.join());
  check(`les codes d'erreur sont bien repérés (${erreurs.size})`, erreurs.size >= 14);
  const oks = new Set<string>([...actions.matchAll(/\?ok=([a-z-]+)/g)].map((m) => m[1]));
  oks.add("cree");
  oks.add("cree-sans-grille");
  oks.add("diplome-sans-mention");
  const okSansPhrase = [...oks].filter((c) => !messageDe(MESSAGES_OK, c));
  check("chaque code de succès a sa phrase", okSansPhrase.length === 0, okSansPhrase.join());
  check("un code hérité d'un objet ne donne rien", messageDe(MESSAGES_ERREUR, "constructor") === null && messageDe(MESSAGES_OK, "toString") === null);
  check("les actions revérifient la session ET le module (POST direct)",
        (actions.match(/await requireAdmin\(\);\s*await requirePermission\("examens"\);/g) ?? []).length === 5);
  check("le résultat inconnu est refusé, pas pris pour « en cours »", /code: "resultat"/.test(actions));
}

console.log("");
console.log("DIPLOME : ENVOI DISCORD");
async function envoi() {
  interface Appel { url: string; methode: string; headers: Record<string, string>; payload: { content: string; allowed_mentions: { parse: string[]; users: string[] }; attachments: { id: number; filename: string }[] } | null; fichier: { nom: string; type: string; taille: number } | null }
  const fabrique = (reponses: Array<{ statut: number; corps?: unknown } | Error>) => {
    const appels: Appel[] = [];
    const attentes: number[] = [];
    let i = 0;
    const dep: DependancesDiplome = {
      fetch: (async (url: string, init?: RequestInit) => {
        const fd = init?.body instanceof FormData ? init.body : null;
        const f = fd?.get("files[0]");
        appels.push({
          url: String(url),
          methode: String(init?.method),
          headers: (init?.headers ?? {}) as Record<string, string>,
          payload: fd ? JSON.parse(String(fd.get("payload_json"))) : null,
          fichier: f instanceof Blob ? { nom: (f as File).name, type: f.type, taille: f.size } : null,
        });
        const r = reponses[Math.min(i++, reponses.length - 1)];
        if (r instanceof Error) throw r;
        return new Response(r.corps === undefined ? null : JSON.stringify(r.corps), { status: r.statut });
      }) as typeof fetch,
      attendre: async (ms) => { attentes.push(ms); },
    };
    return { dep, appels, attentes };
  };
  const MEMBRE = "444444444444444444";
  const base = {
    salon: "666666666666666666",
    token: "JETON-DE-TEST",
    mentionId: MEMBRE,
    niveau: "intermediaire" as const,
    dateExamen: "2026-07-07",
    png: new Uint8Array([137, 80, 78, 71, 1, 2, 3]),
    env: { SITE_URL: "https://club.exemple.org", NODE_ENV: "production" } as Record<string, string | undefined>,
  };
  const bon = { statut: 200, corps: { id: "777777777777777777", attachments: [{ filename: "diplome-intermediaire.png" }], mentions: [{ id: MEMBRE }] } };

  {
    const { dep, appels } = fabrique([bon]);
    const r = await envoyerDiplome(base, dep);
    check("succès : « ok », avec l'identifiant du message", r.etat === "ok" && r.messageId === "777777777777777777");
    const a = appels[0];
    check("un seul POST, sur le salon", appels.length === 1 && a.methode === "POST" && a.url === `https://discord.com/api/v10/channels/${base.salon}/messages`);
    check("jeton du bot et User-Agent exigé", a.headers.Authorization === "Bot JETON-DE-TEST" && /^DiscordBot \(https:\/\/club\.exemple\.org, /.test(a.headers["User-Agent"]));
    check("pas de Content-Type posé à la main (la frontière du multipart vient de fetch)", !Object.keys(a.headers).some((k) => k.toLowerCase() === "content-type"));
    check("la mention est dans le texte, et SEULE cette personne est autorisée", a.payload?.content.includes(`<@${MEMBRE}>`) === true && memes(a.payload?.allowed_mentions, { parse: [], users: [MEMBRE] }));
    check("pièce jointe déclarée et envoyée, nom ASCII", a.payload?.attachments[0].filename === "diplome-intermediaire.png" && a.fichier?.nom === "diplome-intermediaire.png" && a.fichier?.type === "image/png" && a.fichier?.taille === 7);
    check("le message annonce le niveau et la date, sans nom de membre", /Intermédiaire/.test(a.payload?.content ?? "") && /7 juillet 2026/.test(a.payload?.content ?? ""));
    check("le jeton n'est jamais dans le rapport", !JSON.stringify(r).includes("JETON-DE-TEST"));
  }
  {
    const { dep } = fabrique([{ statut: 200, corps: { id: "1", attachments: [], mentions: [{ id: MEMBRE }] } }]);
    const r = await envoyerDiplome(base, dep);
    check("posté SANS pièce jointe : « sans-fichier », message retrouvable", r.etat === "sans-fichier" && r.messageId === "1");
  }
  {
    const { dep } = fabrique([{ statut: 200, corps: { id: "1", attachments: [{ filename: "x.png" }], mentions: [] } }]);
    const r = await envoyerDiplome(base, dep);
    check("posté sans mention retenue : « ok-sans-mention » (le diplôme EST envoyé)", r.etat === "ok-sans-mention" && r.messageId === "1");
  }
  {
    const { dep } = fabrique([{ statut: 200, corps: { id: "1" } }]);
    check("réponse sans pièce jointe du tout : « sans-fichier »", (await envoyerDiplome(base, dep)).etat === "sans-fichier");
  }
  for (const [statut, code, attendu] of [
    [403, 50013, "permission"],
    [401, 0, "configuration"],
    [404, 10003, "configuration"],
    [404, 10004, "configuration"],
    [404, undefined, "echec"],
    [500, undefined, "echec"],
    [413, 40005, "echec"],
  ] as const) {
    const { dep } = fabrique([{ statut, corps: { code, message: "refusé" } }]);
    const r = await envoyerDiplome(base, dep);
    check(`HTTP ${statut}${code ? ` (code ${code})` : ""} : « ${attendu} »`, r.etat === attendu && r.messageId === null);
  }
  {
    const { dep, appels, attentes } = fabrique([{ statut: 429, corps: { retry_after: 0.5 } }, bon]);
    const r = await envoyerDiplome(base, dep);
    check("429 court : on attend une fois, on rejoue le corps entier, ça passe", r.etat === "ok" && attentes[0] === 500 && appels.length === 2 && appels[1].fichier?.taille === 7);
  }
  {
    const { dep, appels, attentes } = fabrique([{ statut: 429, corps: { retry_after: 30 } }]);
    const r = await envoyerDiplome(base, dep);
    check("429 long : on n'attend pas, on le dit", r.etat === "echec" && attentes.length === 0 && appels.length === 1);
  }
  {
    const jeton = "SECRET-AVANT\nSECRET-APRES";
    const { dep } = fabrique([new TypeError(`Headers.append: "Bot ${jeton}" is an invalid header value.`)]);
    const r = await envoyerDiplome({ ...base, token: jeton }, dep);
    check("une exception qui cite le jeton n'est jamais rapportée en clair (ni brut, ni échappé)",
      r.etat === "echec" && !JSON.stringify(r).includes("SECRET-AVANT") && !JSON.stringify(r).includes("SECRET-APRES") && r.details.some((d) => d.includes("***")));
    check("sansSecret : jeton rogné, échappé, absent ou trop court",
      sansSecret("x abc12345 y", "abc12345") === "x *** y" && sansSecret("x abc12345 y", " abc12345\n") === "x *** y"
      && sansSecret("x a\\nb12 y", "a\nb12") === "x *** y" && sansSecret("rien", null) === "rien" && sansSecret("a b", "a") === "a b");
  }
  {
    const { dep } = fabrique([new Error("réseau coupé")]);
    const r = await envoyerDiplome(base, dep);
    check("réseau coupé : « echec », sans lever", r.etat === "echec" && r.details.some((d) => /réseau coupé/.test(d)));
  }
  {
    const { dep, appels } = fabrique([bon]);
    check("salon absent : « configuration », rien envoyé", (await envoyerDiplome({ ...base, salon: undefined }, dep)).etat === "configuration" && appels.length === 0);
    check("salon mal formé : « configuration »", (await envoyerDiplome({ ...base, salon: "../x" }, dep)).etat === "configuration" && appels.length === 0);
    check("jeton absent : « configuration »", (await envoyerDiplome({ ...base, token: "" }, dep)).etat === "configuration" && appels.length === 0);
    check("compte à mentionner absent ou mal formé : rien envoyé, jamais dans le texte", (await envoyerDiplome({ ...base, mentionId: null }, dep)).etat === "configuration"
      && (await envoyerDiplome({ ...base, mentionId: "12>@everyone" }, dep)).etat === "configuration" && appels.length === 0);
  }
  check("nom de fichier : par niveau, ASCII", IDS_NIVEAUX.every((n) => /^diplome-[a-z]+\.png$/.test(nomDuFichier(n))));
  check("le message ne contient aucun texte saisi", messageDuDiplome({ mentionId: MEMBRE, niveau: "avance", dateExamen: "2026-01-31" }) === `Félicitations <@${MEMBRE}> ! Voici ton diplôme de dressage, niveau « Avancé » pour l'examen du 31 janvier 2026.`);
  check("date illisible : le message se passe de la date, sans lever", !/pour l'examen/.test(messageDuDiplome({ mentionId: MEMBRE, niveau: "avance", dateExamen: "n'importe quoi" })));
}

envoi().then(() => {
  console.log("");
  console.log(ko === 0 ? "=> TOUT PASSE" : `=> ${ko} ECHEC(S)`);
  process.exit(ko === 0 ? 0 : 1);
});
