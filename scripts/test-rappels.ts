import { resolveWeek, type OverrideInput } from "@/lib/schedule/core";
import {
  COULEURS,
  LIMITES,
  PHRASE_PRESENCE,
  PRESENCE,
  annuleesDuJour,
  cleDEnvoi,
  cleDuJour,
  messageAucuneSeance,
  lireDestinataires,
  mentionRetenue,
  mentionsAutorisees,
  messageDuRappel,
  prochaineSeance,
  rappelsDus,
  tailleEncadre,
  type MessageDiscord,
  type RappelDu,
} from "@/lib/schedule/rappels";
import {
  LIBELLE_TOUT_LE_MONDE,
  TOUT_LE_MONDE,
  destinatairesDuCours,
  enregistrerMentions,
  libelleDestinataires,
  libelleRoleRetire,
  lireRolesMentionnables,
  memesMentions,
  mentionsCochees,
  rolesRetires,
  texteDeMention,
} from "@/lib/schedule/mentions";
import { verdictDuPassage } from "@/lib/schedule/passage";
import { maintenantIci } from "@/lib/dates";
import { COULEUR_ACCENT } from "@/lib/discord/protocole";
import { ajouterReactions, userAgent } from "@/lib/discord/reactions";

/**
 * Tests du rappel des cours — sans Discord, sans MySQL, sans horloge.
 *
 * Tout ce qui est difficile ici est une question de MOMENT, et un moment se
 * teste mal en attendant. L'instant courant est donc une donnee, pas une
 * lecture de l'horloge : `rappelsDus` recoit l'instant vecu ici.
 *
 * Le rappel porte sur le JOUR MEME, a 18 h. Les seances du club sont a 21 h :
 * trois heures suffisent pour s'annoncer, alors qu'annoncer la veille parle
 * d'un cours dont personne ne se soucie encore.
 */

let ko = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "OK   " : "ECHEC"}  ${label}${detail ? "  " + detail : ""}`);
  if (!ok) ko++;
};

const ov = (p: Partial<OverrideInput> & { id: number }): OverrideInput => ({
  slotId: null,
  date: "2026-09-15",
  action: "add",
  title: "Dressage",
  description: null,
  startTime: "21:00",
  endTime: "22:00",
  category: "dressage",
  reason: null,
  ...p,
});

/** Une semaine contenant les seules occurrences decrites. */
const semaine = (overrides: OverrideInput[]) => resolveWeek("2026-09-14", [], overrides);

/** Tout le texte d'un message, mention et encadre compris, pour y chercher une chaine. */
const aplatir = (m: MessageDiscord) =>
  [
    m.content ?? "",
    ...m.embeds.flatMap((e) => [
      e.title,
      e.description ?? "",
      ...(e.fields ?? []).flatMap((f) => [f.name, f.value]),
      e.footer?.text ?? "",
    ]),
  ].join(" ");

const instant = (date: string, heure: string) => ({ date, heure });
const RIEN = new Set<string>();

// Les assertions portent sur UNE sorte de rappel a la fois : compter le total
// melangerait les seances annoncees et les journees vides, qui n'ont ni la meme
// fenetre ni le meme message.
const seances = (r: RappelDu[]) => r.filter((x) => x.kind === "seance");
const vides = (r: RappelDu[]) => r.filter((x) => x.kind === "rien");

// La seance de reference : mardi 15 septembre 2026, 21h-22h.
const mardi = semaine([ov({ id: 1 })]);

console.log("FENETRE DU RAPPEL — LE JOUR MEME");
check("la veille au soir : rien, ce n'est plus le sujet",
      seances(rappelsDus(instant("2026-09-14", "18:00"), mardi, RIEN)).length === 0);
check("le jour meme a 17h59 : pas encore",
      seances(rappelsDus(instant("2026-09-15", "17:59"), mardi, RIEN)).length === 0);
check("a 18h00 pile : du",
      seances(rappelsDus(instant("2026-09-15", "18:00"), mardi, RIEN)).length === 1);
check("a 20h59 : encore du, un passage a pu etre manque",
      seances(rappelsDus(instant("2026-09-15", "20:59"), mardi, RIEN)).length === 1);
check("a 21h00, l'heure du debut : trop tard",
      seances(rappelsDus(instant("2026-09-15", "21:00"), mardi, RIEN)).length === 0);
check("apres la seance : rien",
      seances(rappelsDus(instant("2026-09-15", "23:30"), mardi, RIEN)).length === 0);
check("le lendemain : rien",
      seances(rappelsDus(instant("2026-09-16", "18:00"), mardi, RIEN)).length === 0);

console.log("");
console.log("UNE SEANCE QUI NE COMMENCE PAS APRES 18 H");
{
  // La regle : le 18 h qui precede le plus pres. On ne peut pas rappeler a 18 h
  // un cours de 15 h, donc ce sera 18 h la veille.
  const apresMidi = semaine([ov({ id: 10, date: "2026-09-16", startTime: "15:00", endTime: "17:00" })]);
  check("un cours de 15 h est annonce a 18 h la veille",
        seances(rappelsDus(instant("2026-09-15", "18:00"), apresMidi, RIEN)).length === 1);
  check("pas avant 18 h la veille",
        seances(rappelsDus(instant("2026-09-15", "17:59"), apresMidi, RIEN)).length === 0);
  check("encore du a 14h59 le jour meme",
        seances(rappelsDus(instant("2026-09-16", "14:59"), apresMidi, RIEN)).length === 1);
  check("plus a 15h00, l'heure du debut",
        seances(rappelsDus(instant("2026-09-16", "15:00"), apresMidi, RIEN)).length === 0);

  // Une seance a 18h00 pile : la borne etant stricte, elle bascule sur la veille.
  const pile = semaine([ov({ id: 11, date: "2026-09-16", startTime: "18:00", endTime: "19:00" })]);
  check("une seance a 18h00 pile est annoncee la veille",
        seances(rappelsDus(instant("2026-09-15", "20:00"), pile, RIEN)).length === 1);
  check("et plus a 18h00 le jour meme",
        seances(rappelsDus(instant("2026-09-16", "18:00"), pile, RIEN)).length === 0);

  // LE CAS QUI MOTIVE LA REGLE : a 0 h 00 pile, la variante « ouvrir a minuit »
  // donnait une fenetre vide et la seance n'etait JAMAIS annoncee.
  const minuit = semaine([ov({ id: 12, date: "2026-09-16", startTime: "00:00", endTime: "01:00" })]);
  check("une seance a 0h00 pile est bien annoncee, la veille au soir",
        seances(rappelsDus(instant("2026-09-15", "18:00"), minuit, RIEN)).length === 1);
  check("et plus a 0h00 pile",
        seances(rappelsDus(instant("2026-09-16", "00:00"), minuit, RIEN)).length === 0);

  // Une balade nocturne : on la pense comme la nuit du soir precedent, et c'est
  // ce que la regle produit.
  const nocturne = semaine([ov({ id: 13, date: "2026-09-16", startTime: "00:30", endTime: "02:00" })]);
  check("une balade de 0h30 est annoncee le soir d'avant",
        seances(rappelsDus(instant("2026-09-15", "18:00"), nocturne, RIEN)).length === 1);
}

console.log("");
console.log("CE QUI NE SE RAPPELLE PAS");
const annulee = resolveWeek(
  "2026-09-14",
  [
    {
      id: 5, dayOfWeek: 2, title: "Dressage", description: null,
      startTime: "21:00", endTime: "22:00", category: "dressage",
      intervalWeeks: 1, anchorDate: null, startsOn: null, endsOn: null, isActive: true,
    },
  ],
  [ov({ id: 2, slotId: 5, action: "cancel", title: null, startTime: null, endTime: null, reason: "Serveur en maintenance" })],
);
check("une seance annulee ne se rappelle jamais",
      seances(rappelsDus(instant("2026-09-15", "18:30"), annulee, RIEN)).length === 0);
check("un rappel deja envoye ne repart pas",
      seances(rappelsDus(instant("2026-09-15", "18:30"), mardi,
              new Set([cleDEnvoi(mardi.flatMap((j) => j.occurrences)[0].key, "seance")]))).length === 0);
check("une semaine sans rien : aucune seance annoncee",
      seances(rappelsDus(instant("2026-09-15", "18:30"), semaine([]), RIEN)).length === 0);

console.log("");
console.log("UN REPOS N'EST PAS UNE SEANCE (#4)");
{
  // Le cas releve : un Repos samedi a 0 h produisait, le vendredi a 18 h, un
  // rappel @everyone complet — « Personne », reactions, renvoi au panneau.
  const repos = (p: Partial<OverrideInput> & { id: number }) =>
    ov({ title: "Repos", category: "repos", startTime: "00:00", endTime: "23:59", ...p });
  const samediRepos = semaine([repos({ id: 20, date: "2026-09-19" })]);
  check("un Repos a 0 h ne declenche aucun rappel la veille",
        seances(rappelsDus(instant("2026-09-18", "18:00"), samediRepos, RIEN)).length === 0);
  // Le jour meme, il faut un Repos DANS la fenetre du jour : pour une seance a 0 h elle
  // va de la veille 18 h au jour meme 0 h, donc le samedi a 18 h aucune seance a 0 h
  // n'est jamais rappelee, Repos ou non — ce test-la passerait meme sans le filtre.
  // Un Repos du samedi soir (19 h - 23 h) ouvre sa fenetre le samedi a 18 h : sans le
  // filtre, il serait rappele.
  const samediSoirRepos = semaine([repos({ id: 25, date: "2026-09-19", startTime: "19:00", endTime: "23:00" })]);
  check("ni un Repos du soir, le jour meme a 18 h (sa fenetre est ouverte)",
        seances(rappelsDus(instant("2026-09-19", "18:00"), samediSoirRepos, RIEN)).length === 0);
  check("ni a 18h59, juste avant son debut",
        seances(rappelsDus(instant("2026-09-19", "18:59"), samediSoirRepos, RIEN)).length === 0);
  const memeHeureSeance = semaine([ov({ id: 26, date: "2026-09-19", startTime: "19:00", endTime: "23:00" })]);
  check("la meme plage en vraie seance est rappelee : le Repos est bien ce qui l'ecarte",
        seances(rappelsDus(instant("2026-09-19", "18:00"), memeHeureSeance, RIEN)).length === 1);
  const leSamedi = vides(rappelsDus(instant("2026-09-19", "18:00"), samediRepos, RIEN)).filter((r) => r.date === "2026-09-19");
  check("une journee de seul Repos est « rien de prevu »", leSamedi.length === 1 && leSamedi[0].cle === cleDuJour("2026-09-19"));

  // Un Repos a cote d'une vraie seance : seule la seance est annoncee.
  const melange = semaine([repos({ id: 21, date: "2026-09-15", startTime: "19:00", endTime: "20:00" }), ov({ id: 22 })]);
  const dus = seances(rappelsDus(instant("2026-09-15", "18:00"), melange, RIEN));
  check("un Repos a cote d'une seance : seule la seance est rappelee",
        dus.length === 1 && dus[0].occurrence?.category === "dressage", dus.map((d) => d.occurrence?.title).join(", "));
  check("et le jour n'est pas annonce vide",
        !vides(rappelsDus(instant("2026-09-15", "18:00"), melange, RIEN)).some((r) => r.date === "2026-09-15"));

  // « Prochaine seance » ne nomme jamais un Repos.
  const suite = semaine([repos({ id: 23, date: "2026-09-16" }), ov({ id: 24, date: "2026-09-17", title: "Saut" })]);
  check("la prochaine seance saute le Repos", prochaineSeance(suite, "2026-09-15")?.title === "Saut",
        prochaineSeance(suite, "2026-09-15")?.title ?? "(aucune)");
  check("et ne nomme rien s'il n'y a que du Repos", prochaineSeance(samediRepos, "2026-09-15") === undefined);
  check("une seance annulee n'est pas la prochaine non plus",
        prochaineSeance(annulee, "2026-09-14") === undefined);

  // Un Repos ANNULE n'est pas une « seance annulee » a annoncer.
  const reposAnnule = samediRepos.map((j) => ({ ...j, occurrences: j.occurrences.map((o) => ({ ...o, cancelled: true })) }));
  check("un Repos annule n'est pas une seance annulee",
        reposAnnule.some((j) => j.occurrences.length > 0) && annuleesDuJour(reposAnnule, "2026-09-19").length === 0);
  check("une vraie seance annulee, si",
        annuleesDuJour(annulee, "2026-09-15").length === 1 && annuleesDuJour(annulee, "2026-09-16").length === 0);
}

console.log("");
console.log("PLUSIEURS SEANCES LE MEME SOIR");
const deux = semaine([
  ov({ id: 3, date: "2026-09-15", startTime: "21:00", title: "Dressage" }),
  ov({ id: 4, date: "2026-09-15", startTime: "19:00", title: "Balade" }),
]);
{
  const dus = seances(rappelsDus(instant("2026-09-15", "18:00"), deux, RIEN));
  check("les deux sont dues", dus.length === 2);
  check("triees par horaire, la plus tot d'abord",
        dus[0]?.occurrence?.title === "Balade",
        dus.map((d) => d.occurrence?.title ?? "(rien)").join(" puis "));
  const apres19h = seances(rappelsDus(instant("2026-09-15", "19:30"), deux, RIEN));
  check("passe 19h, seule celle de 21h reste due",
        apres19h.length === 1 && apres19h[0]?.occurrence?.title === "Dressage");
}

console.log("");
console.log("LES JOURNEES VIDES");
{
  // `mardi` ne porte qu'une seance, le 15 : les six autres jours sont vides.
  const le16 = (heure: string, date = "2026-09-16") =>
    vides(rappelsDus(instant(date, heure), mardi, RIEN)).filter((r) => r.date === "2026-09-16");

  check("pas annonce la veille", le16("18:00", "2026-09-15").length === 0);
  check("pas annonce a 17h59 le jour meme", le16("17:59").length === 0);
  check("annonce a 18h00", le16("18:00").length === 1);
  check("encore annonce a 23h59", le16("23:59").length === 1);
  check("plus annonce le lendemain : la journee est passee",
        le16("00:00", "2026-09-17").length === 0);
  check("la cle porte le jour, pas une seance",
        le16("18:00")[0]?.cle === cleDuJour("2026-09-16"), le16("18:00")[0]?.cle ?? "(rien)");
  check("un jour qui porte une seance n'est pas annonce vide",
        vides(rappelsDus(instant("2026-09-15", "18:00"), mardi, RIEN))
          .some((r) => r.date === "2026-09-15") === false);
  check("deja annonce : ne repart pas",
        vides(rappelsDus(instant("2026-09-16", "18:00"), mardi,
              new Set([cleDEnvoi(cleDuJour("2026-09-16"), "rien")])))
          .filter((r) => r.date === "2026-09-16").length === 0);
  // Choix assume : une journee dont la seule seance est annulee est annoncee
  // vide. C'est vrai pour qui attendait, et le taire ne laisserait AUCUN
  // message — pire que d'en laisser un incomplet.
  check("une journee dont tout est annule est annoncee vide",
        vides(rappelsDus(instant("2026-09-15", "18:30"), annulee, RIEN))
          .some((r) => r.date === "2026-09-15"));

  // Le message d'un soir sans seance.
  const t = messageAucuneSeance("2026-09-16", "2026-09-16",
    { salonPresences: "1548023695648366692" });
  const eT = t.embeds[0];
  check("dit qu'il n'y a rien aujourd'hui", eT.title.includes("Rien de prévu aujourd'hui"), eT.title);
  check("nomme le jour, avec sa majuscule", eT.description === "Mercredi 16 septembre 2026", eT.description ?? "");
  check("renvoie lui aussi vers le panneau des presences, dans un champ",
        (eT.fields ?? []).some((f) => f.value.includes("<#1548023695648366692>") && f.value.includes("Mes présences")));
  check("et plus vers des absences", !aplatir(t).toLowerCase().includes("absence"));
  check("ne notifie personne : pas de mention au-dessus de l'encadre", t.content === undefined);
  check("ne demande la presence de personne", !aplatir(t).includes("✅"));
  check("porte la couleur des soirs sans seance", eT.color === COULEURS.rien);
  check("plus rien de l'ancienne identite (nom, lune)", !/great ladies|legacy|🌙/i.test(aplatir(t)), eT.title);

  const avecSuite = messageAucuneSeance("2026-09-16", "2026-09-16",
    { prochaine: mardi.flatMap((j) => j.occurrences)[0] });
  check("nomme la prochaine seance quand on la connait",
        (avecSuite.embeds[0].fields ?? []).some((f) => f.name === "Prochaine séance" && f.value.includes("**Dressage**")));

  // Une journee « vide » parce qu'on a annule n'est pas une journee vide : le
  // motif est precisement ce qu'on veut lire.
  const annuleeDuJour = annulee.flatMap((j) => j.occurrences).filter((o) => o.cancelled);
  const tAnnule = messageAucuneSeance("2026-09-15", "2026-09-15", { annulees: annuleeDuJour });
  const eA = tAnnule.embeds[0];
  check("une journee annulee le dit, au lieu de « rien de prevu »",
        eA.title.includes("Séance annulée") && !aplatir(tAnnule).includes("Rien de prévu"), eA.title);
  check("et donne le motif", (eA.fields ?? []).some((f) => f.value.includes("Serveur en maintenance")));
  check("dans la couleur d'une annulation", eA.color === COULEURS.annulee);
}

console.log("");
console.log("LE RAPPEL D'UNE SEANCE");
{
  const ROLE = "1500000000000000010";
  const SALON = "1548023695648366692";
  const o = mardi.flatMap((j) => j.occurrences)[0];

  // LA propriete qui compte le plus : une mention placee DANS un encadre
  // s'affiche mais ne notifie personne. Elle doit vivre seule dans `content`.
  const m = messageDuRappel(o, "2026-09-15", [], { destinataires: "tous", salonPresences: SALON });
  const e = m.embeds[0];
  check("@everyone est au-dessus de l'encadre, et seul", m.content === "@everyone", m.content ?? "(aucune)");
  check("et AUCUNE mention dans l'encadre, ou elle ne notifierait pas",
        !aplatir({ embeds: m.embeds }).includes("@everyone") && !aplatir({ embeds: m.embeds }).includes("<@&"));
  check("un role reste possible", messageDuRappel(o, "2026-09-15", [], { destinataires: { roles: [ROLE] } }).content === `<@&${ROLE}>`);
  check("sans destinataire : rien au-dessus de l'encadre", messageDuRappel(o, "2026-09-15").content === undefined);
  check("un seul encadre", m.embeds.length === 1);

  check("le titre porte la seance, le jour et l'horaire",
        e.title.includes("Dressage") && e.title.includes("aujourd'hui") && e.title.includes("21h – 22h"), e.title);
  check("nomme le jour si le rappel part un autre jour",
        messageDuRappel(o, "2026-09-10").embeds[0].title.includes("mardi 15 septembre 2026"));
  check("porte l'accent de la charte", e.color === COULEURS.seance && COULEURS.seance === COULEUR_ACCENT);
  check("trois couleurs distinctes : seance, rien, annulee",
        new Set([COULEURS.seance, COULEURS.rien, COULEURS.annulee]).size === 3);
  check("porte le pied des notifications du club", e.footer?.text === "Queen Pearls — Emploi du temps", e.footer?.text ?? "");

  const champ = (msg: MessageDiscord, nom: string) =>
    (msg.embeds[0].fields ?? []).find((f) => f.name.includes(nom));

  check("demande la presence", champ(m, "Serez-vous là")?.value === PHRASE_PRESENCE);
  check("avec les trois reactions demandees",
        ["✅", "❌", "❓"].every((emoji) => PHRASE_PRESENCE.includes(emoji)));
  check("« Pas encore annoncée ? » renvoie vers le panneau, cliquable dans un champ",
        champ(m, "Pas encore annoncée")?.value.includes(`<#${SALON}>`) === true &&
        champ(m, "Pas encore annoncée")?.value.includes("Mes présences") === true);
  check("et pas dans le titre, ou le lien ne s'afficherait pas", !e.title.includes("<#"));
  check("sans salon configure, le renvoi reste lisible en mots",
        champ(messageDuRappel(o, "2026-09-15"), "Pas encore annoncée")?.value.includes("le salon des présences") === true);
  check("plus aucune mention d'absence", !aplatir(m).toLowerCase().includes("absence"));

  const avecPresentes = messageDuRappel(o, "2026-09-15", [{ nom: "Marie" }, { nom: "Julie" }]);
  check("liste les presences annoncees, triees par nom", champ(avecPresentes, "annoncée")?.value === "Julie, Marie",
        champ(avecPresentes, "annoncée")?.value ?? "");
  check("accorde le pluriel", champ(avecPresentes, "annoncée")?.name === "✅ 2 présentes annoncées");
  check("une seule presence reste au singulier",
        champ(messageDuRappel(o, "2026-09-15", [{ nom: "Marie" }]), "annoncée")?.name === "✅ 1 présente annoncée");
  check("sans presence, on le dit plutot que de taire le champ",
        champ(messageDuRappel(o, "2026-09-15"), "Présences annoncées")?.value === "Personne pour l'instant.");
  check("un pseudo ne passe pas en italique",
        champ(messageDuRappel(o, "2026-09-15", [{ nom: "_Lyra_" }]), "annoncée")?.value === "\\_Lyra\\_");
  // Un compte sans fiche dont le surnom est un lien masque : poste avec @everyone,
  // il etait cliquable vers une adresse arbitraire (#5).
  const phishing = messageDuRappel(o, "2026-09-15", [{ nom: "[Lyra](https://phish.example/login)" }, { nom: "Marie" }],
    { destinataires: "tous", salonPresences: SALON });
  const valeurPhishing = champ(phishing, "annoncée")?.value ?? "";
  check("un pseudo [x](https://…) ne produit aucun lien masque",
        !/(^|[^\\])\]\(/.test(aplatir(phishing)) && valeurPhishing.includes("\\[Lyra\\]\\(https://phish.example/login\\)"),
        valeurPhishing);
  check("le renvoi au salon, fabrique par le code, reste un lien",
        champ(phishing, "Pas encore annoncée")?.value.includes(`<#${SALON}>`) === true && phishing.content === "@everyone");
  // Le premier nom ouvre la valeur du champ : « # … » en faisait un titre de toute la liste (#12).
  const titreVole = champ(messageDuRappel(o, "2026-09-15", [{ nom: "# Lyra" }, { nom: "Marie" }]), "annoncée")?.value ?? "";
  check("un nom en tete de liste ne fait pas un titre", titreVole === "\\# Lyra, Marie", titreVole);
  const citation = champ(messageDuRappel(o, "2026-09-15", [{ nom: "> Lyra" }]), "annoncée")?.value ?? "";
  check("ni une citation", citation === "\\> Lyra", citation);
  const puce = champ(messageDuRappel(o, "2026-09-15", [{ nom: "-# Lyra" }]), "annoncée")?.value ?? "";
  check("ni un petit texte", puce === "\\-# Lyra", puce);
  check("des noms tous blancs ne laissent pas un champ vide (Discord le refuserait)",
        (champ(messageDuRappel(o, "2026-09-15", [{ nom: "  " }]), "annoncée")?.value ?? "").length > 0);
  check("l'ordre des champs : qui vient, la question, le panneau",
        (m.embeds[0].fields ?? []).map((f) => f.name).join(" | ") === "✅ Présences annoncées | Serez-vous là ? | Pas encore annoncée ?",
        (m.embeds[0].fields ?? []).map((f) => f.name).join(" | "));

  // Le titre devient un lien vers l'emploi du temps quand on connait le site —
  // et la cle `url` est ABSENTE sinon : Discord refuse le message entier devant
  // une adresse vide.
  const avecSite = messageDuRappel(o, "2026-09-15", [], { urlSite: "https://exemple.fr/" });
  check("titre cliquable vers l'emploi du temps", avecSite.embeds[0].url === "https://exemple.fr/emploi-du-temps",
        avecSite.embeds[0].url ?? "");
  check("sans adresse, la cle url n'existe pas du tout", !("url" in messageDuRappel(o, "2026-09-15").embeds[0]));
  check("une adresse vide vaut pas d'adresse", !("url" in messageDuRappel(o, "2026-09-15", [], { urlSite: "  " }).embeds[0]));

  // Une espace finale dans le titre — il en existe en base.
  const espace = semaine([ov({ id: 9, title: "Dressage " })]);
  check("un titre a espace finale est nettoye",
        messageDuRappel(espace.flatMap((j) => j.occurrences)[0], "2026-09-15").embeds[0].title.startsWith("📅 Dressage — "));

  // Une description contenant @everyone ou @here : dans l'encadre, elle ne peut
  // notifier personne, et `content` ne porte toujours que la mention choisie.
  const piege = semaine([ov({ id: 14, description: "Venez nombreuses @everyone @here !" })]);
  const oPiege = piege.flatMap((j) => j.occurrences)[0];
  const mPiege = messageDuRappel(oPiege, "2026-09-15", [], { destinataires: { roles: [ROLE] } });
  check("un @everyone de la description reste dans l'encadre, et nulle part ailleurs",
        mPiege.content === `<@&${ROLE}>` &&
        mPiege.embeds[0].description?.includes("@everyone") === true);
  check("meme avec @everyone choisi, `content` ne porte QUE la mention",
        messageDuRappel(oPiege, "2026-09-15", [], { destinataires: "tous" }).content === "@everyone");
}

console.log("");
console.log("QUI NOTIFIER");
{
  const ROLE = "1500000000000000010";
  check("reglage absent : tout le serveur (choix du club)", lireDestinataires(undefined) === "tous" && lireDestinataires("") === "tous");
  check("« everyone », « @everyone », « tous » : tout le serveur",
        ["everyone", "@everyone", "Tous", " EVERYONE "].every((v) => lireDestinataires(v) === "tous"));
  check("« aucune » : personne", lireDestinataires("aucune") === null && lireDestinataires("personne") === null);
  check("un identifiant : ce role", JSON.stringify(lireDestinataires(ROLE)) === JSON.stringify({ roles: [ROLE] }));
  check("une valeur illisible ne reveille PAS tout le serveur", lireDestinataires("petite etoile") === null && lireDestinataires("12") === null);

  check("@everyone : seul « everyone » est autorise, aucun role",
        JSON.stringify(mentionsAutorisees("tous")) === JSON.stringify({ parse: ["everyone"] }));
  check("un role : lui seul, et pas @everyone",
        JSON.stringify(mentionsAutorisees({ roles: [ROLE] })) === JSON.stringify({ parse: [], roles: [ROLE] }));
  check("personne : rien n'est autorise", JSON.stringify(mentionsAutorisees(null)) === JSON.stringify({ parse: [] }));

  // Sans la permission, Discord poste quand meme et ne notifie personne : le message cree le dit.
  check("@everyone retenu", mentionRetenue("tous", { mention_everyone: true }));
  check("@everyone ignore (permission manquante) : detecte", !mentionRetenue("tous", { mention_everyone: false }));
  check("role ignore (non mentionnable) : detecte", !mentionRetenue({ roles: [ROLE] }, { mention_roles: [] }));
  check("role retenu", mentionRetenue({ roles: [ROLE] }, { mention_roles: [ROLE] }));
  check("reponse illisible : on ne crie pas au loup", mentionRetenue("tous", null) && mentionRetenue("tous", {}));
  check("sans destinataire, rien a verifier", mentionRetenue(null, { mention_everyone: false }));
}

console.log("");
console.log("QUI NOTIFIER : PLUSIEURS ROLES, ET LE CHOIX DE CHAQUE COURS");
{
  // Identifiants de TEST, inventes : aucun identifiant reel ne s'ecrit dans le code.
  const A = "1500000000000000011";
  const B = "1500000000000000012";
  const C = "1500000000000000013";
  const ROLES = lireRolesMentionnables(`Reines=${A}, Instructrices / instructeurs=${B}; Membres (queens)=${C}`);

  check("la liste des roles se lit : noms et identifiants",
        ROLES.length === 3 && ROLES[1].nom === "Instructrices / instructeurs" && ROLES[2].id === C,
        JSON.stringify(ROLES));
  check("une entree illisible est ignoree, pas fatale",
        lireRolesMentionnables(`Sans id, Id trop court=12, =${A}, Bon=${B}`).map((r) => r.nom).join("|") === "Bon");
  check("un identifiant en double n'est propose qu'une fois",
        lireRolesMentionnables(`Un=${A},Deux=${A}`).length === 1);
  check("liste absente ou vide : aucun role", lireRolesMentionnables(undefined).length === 0 && lireRolesMentionnables("").length === 0);
  // Au-dela de 20 roles, on ne propose pas plus de cases qu'on ne sait en enregistrer.
  const beaucoup = lireRolesMentionnables(
    Array.from({ length: 25 }, (_, i) => `Role ${i + 1}=15000000000000001${String(i).padStart(2, "0")}`).join(","));
  check("la liste proposee est plafonnee a 20 roles",
        beaucoup.length === 20 && beaucoup[19].nom === "Role 20" &&
        enregistrerMentions(beaucoup.map((r) => r.id), beaucoup)?.split(",").length === 20);

  // Le reglage du SITE accepte maintenant plusieurs roles.
  check("le reglage du site accepte plusieurs roles",
        JSON.stringify(lireDestinataires(`${A},${B}`)) === JSON.stringify({ roles: [A, B] }));
  check("« everyone » avec des roles vaut « everyone » : il les contient", lireDestinataires(`${A}, everyone`) === "tous");
  check("un role bien ecrit et une faute de frappe : personne, pas tout le serveur",
        lireDestinataires(`${A}, reines`) === null);
  check("« aucune » melange a un role : personne", lireDestinataires(`aucune,${A}`) === null);
  // Une valeur faite de separateurs n'est pas une valeur vide : illisible, donc personne.
  check("des separateurs seuls ne reveillent PAS tout le serveur",
        [",", " , ", ";", ",,;", " ; , "].every((v) => lireDestinataires(v) === null));
  check("vide ou espaces : toujours tout le serveur (reglage absent)",
        lireDestinataires("") === "tous" && lireDestinataires("   ") === "tous" && lireDestinataires(null) === "tous");

  // Le message.
  check("plusieurs roles : une mention chacun, dans `content`",
        texteDeMention({ roles: [A, B] }) === `<@&${A}> <@&${B}>`);
  check("et tous autorises, aucun @everyone",
        JSON.stringify(mentionsAutorisees({ roles: [A, B] })) === JSON.stringify({ parse: [], roles: [A, B] }));
  check("un role manquant dans la reponse de Discord est detecte",
        !mentionRetenue({ roles: [A, B] }, { mention_roles: [A] }));
  check("tous presents : retenu", mentionRetenue({ roles: [A, B] }, { mention_roles: [B, A] }));

  // Enregistrer le choix d'un cours.
  check("on enregistre les roles COCHES, dans l'ordre de la liste, pas celui du navigateur",
        enregistrerMentions([C, A], ROLES) === `${A},${C}`);
  check("« tout le monde » est seul : il contient tous les roles",
        enregistrerMentions([TOUT_LE_MONDE, A, B], ROLES) === TOUT_LE_MONDE);
  check("rien de coche : null, c'est-a-dire « ne rien dire »", enregistrerMentions([], ROLES) === null);
  check("n'importe quel texte est ecarte, seuls les identifiants bien formes restent",
        enregistrerMentions(["here", "@role", "", "12", "abc"], ROLES) === null);

  // LE PIEGE QUE LA RELECTURE A TROUVE : un role retire de la liste disparaissait du
  // formulaire, et le premier enregistrement venu ecrivait « rien de coche » — donc le
  // reglage du site, @everyone par defaut — pour un cours qui ne prevenait personne.
  const RETIRE = "1599999999999999999";
  const ROLES_SANS_B = ROLES.filter((r) => r.id !== B);
  check("un role retire de la liste reste enregistre : il est garde, apres ceux de la liste",
        enregistrerMentions([B, A], ROLES_SANS_B) === `${A},${B}`);
  check("le formulaire le montre : c'est un role retire",
        rolesRetires(`${A},${B}`, ROLES_SANS_B).join("|") === B && rolesRetires(`${A},${B}`, ROLES).length === 0);
  check("et son libelle le dit sans afficher l'identifiant entier",
        libelleRoleRetire(B).includes("retiré") && libelleRoleRetire(B).includes(B.slice(-4)) && !libelleRoleRetire(B).includes(B));
  // Aller-retour complet : afficher, ne rien toucher, enregistrer, envoyer.
  const stocke = B;
  const reaffiche = [...mentionsCochees(stocke)];            // le formulaire coche la case du role retire
  const reenregistre = enregistrerMentions(reaffiche, ROLES_SANS_B);
  check("reenregistrer sans rien toucher ne change rien", reenregistre === stocke, String(reenregistre));
  check("et le cours reste SILENCIEUX : jamais retombe sur le reglage du site",
        destinatairesDuCours(reenregistre, "tous", ROLES_SANS_B) === null);
  check("meme avec une liste de roles momentanement vide au moment d'enregistrer",
        enregistrerMentions(mentionsCochees(`${A},${B}`), []) === `${A},${B}`);
  check("decocher la case du role retire le retire pour de bon",
        enregistrerMentions([], ROLES_SANS_B) === null);
  check("un identifiant fabrique est garde mais NE NOTIFIE PERSONNE : la porte, c'est l'envoi",
        enregistrerMentions([A, RETIRE], ROLES) === `${A},${RETIRE}` &&
        JSON.stringify(destinatairesDuCours(`${A},${RETIRE}`, "tous", ROLES)) === JSON.stringify({ roles: [A] }) &&
        destinatairesDuCours(RETIRE, "tous", ROLES) === null);
  check("deux choix se comparent sans ordre ni doublon",
        memesMentions(`${B},${A}`, `${A},${B},${A}`) && memesMentions(null, "") && !memesMentions(A, B) && !memesMentions(A, null));
  check("les cases se relisent : les jetons enregistres",
        mentionsCochees(`${A},${C}`).join("|") === `${A}|${C}` && mentionsCochees(null).length === 0);

  // Qui un cours prévient : le choix du cours, à défaut le réglage du site.
  const SITE = "tous" as const;
  check("un cours sans choix suit le reglage du site", destinatairesDuCours(null, SITE, ROLES) === "tous" &&
        destinatairesDuCours("  ", SITE, ROLES) === "tous");
  check("sans choix, un site « personne » reste silencieux", destinatairesDuCours(null, null, ROLES) === null);
  check("un cours reglé sur des roles previent ces roles, pas le serveur",
        JSON.stringify(destinatairesDuCours(`${A},${B}`, SITE, ROLES)) === JSON.stringify({ roles: [A, B] }));
  check("un cours reglé sur « tout le monde » l'emporte meme sur un site silencieux",
        destinatairesDuCours(TOUT_LE_MONDE, null, ROLES) === "tous");
  check("un role retire de la liste n'est plus mentionne",
        JSON.stringify(destinatairesDuCours(`${A},${B}`, SITE, ROLES.filter((r) => r.id !== B))) === JSON.stringify({ roles: [A] }));
  check("et si plus aucun role du cours n'est dans la liste : PERSONNE, jamais le reglage du site",
        destinatairesDuCours(B, SITE, ROLES.filter((r) => r.id !== B)) === null);
  check("une liste absente du serveur ne laisse passer que « tout le monde »",
        destinatairesDuCours(A, SITE, []) === null && destinatairesDuCours(TOUT_LE_MONDE, null, []) === "tous");

  // L'ecran de l'admin.
  check("le libelle dit qui est prevenu", libelleDestinataires("tous", ROLES).includes("@everyone") &&
        libelleDestinataires(null, ROLES) === "personne" &&
        libelleDestinataires({ roles: [A, C] }, ROLES) === "Reines, Membres (queens)");
  check("un role hors liste se dit (c'est le cas du reglage du site), sans afficher l'identifiant entier",
        libelleDestinataires({ roles: ["1599999999999999999"] }, ROLES) === "un rôle hors liste (…9999)");
  check("la case « tout le monde » a son libelle", LIBELLE_TOUT_LE_MONDE.includes("@everyone"));

  // Resolution : l'exception l'emporte sur le creneau, qui l'emporte sur le site.
  const semaineMentions = resolveWeek("2026-09-14", [
    { id: 1, title: "Dressage", description: null, dayOfWeek: 2, startTime: "21:00", endTime: null, category: "dressage",
      intervalWeeks: 1, anchorDate: null, startsOn: null, endsOn: null, isActive: true, mentions: `${A},${B}` },
    { id: 2, title: "Cross", description: null, dayOfWeek: 3, startTime: "21:00", endTime: null, category: "saut",
      intervalWeeks: 1, anchorDate: null, startsOn: null, endsOn: null, isActive: true, mentions: null },
  ], [
    ov({ id: 10, slotId: 1, date: "2026-09-15", action: "replace", title: null, description: null, startTime: null, endTime: null, category: null, mentions: C }),
    ov({ id: 11, slotId: 2, date: "2026-09-16", action: "replace", title: "Cross exceptionnel", description: null, startTime: null, endTime: null, category: null, mentions: null }),
    ov({ id: 12, date: "2026-09-17", action: "add", title: "Balade", mentions: TOUT_LE_MONDE }),
  ]);
  const occ = (cle: string) => semaineMentions.flatMap((j) => j.occurrences).find((o) => o.key === cle);
  check("une exception qui choisit l'emporte sur le creneau", occ("slot-1-2026-09-15")?.mentions === C);
  check("une exception sans choix reprend celui du creneau (ici, aucun)", occ("slot-2-2026-09-16")?.mentions === null);
  const sansException = resolveWeek("2026-09-21", [
    { id: 1, title: "Dressage", description: null, dayOfWeek: 2, startTime: "21:00", endTime: null, category: "dressage",
      intervalWeeks: 1, anchorDate: null, startsOn: null, endsOn: null, isActive: true, mentions: `${A},${B}` },
  ], []);
  check("sans exception, la seance suit le choix de son creneau",
        sansException.flatMap((j) => j.occurrences)[0]?.mentions === `${A},${B}`);
  check("une exception qui reprend (null) laisse celui du creneau",
        resolveWeek("2026-09-14", [
          { id: 1, title: "Dressage", description: null, dayOfWeek: 2, startTime: "21:00", endTime: null, category: "dressage",
            intervalWeeks: 1, anchorDate: null, startsOn: null, endsOn: null, isActive: true, mentions: A },
        ], [ov({ id: 20, slotId: 1, date: "2026-09-15", action: "replace", title: "Autre", description: null, startTime: null, endTime: null, category: null, mentions: null })])
          .flatMap((j) => j.occurrences)[0]?.mentions === A);
  check("une activite ponctuelle porte son propre choix", occ("extra-12")?.mentions === TOUT_LE_MONDE);
  check("une activite ponctuelle sans choix : null, donc le reglage du site",
        semaine([ov({ id: 30 })]).flatMap((j) => j.occurrences)[0]?.mentions === null);
}

console.log("");
console.log("LES LIMITES D'UN ENCADRE");
{
  const presentes = [{ nom: "ItsCastoor" }, { nom: "Lucy Silentrain" }];

  // C'est la DESCRIPTION qu'on borne : tout le reste doit survivre.
  const long = semaine([ov({ id: 7, description: "x".repeat(5000) })]);
  const mLong = messageDuRappel(long.flatMap((j) => j.occurrences)[0], "2026-09-15", presentes,
    { destinataires: "tous", salonPresences: "1548023695648366692", urlSite: "https://exemple.fr" });
  const eLong = mLong.embeds[0];
  check("une description demesuree tient sous 4096",
        (eLong.description?.length ?? 0) <= LIMITES.description, `${eLong.description?.length} caracteres`);
  check("et l'encadre entier sous 6000", tailleEncadre(eLong) <= LIMITES.total, `${tailleEncadre(eLong)} caracteres`);
  check("elle est coupee, et le dit", eLong.description?.endsWith("…") === true);
  check("les presences survivent", (eLong.fields ?? []).some((f) => f.value.includes("ItsCastoor")));
  check("la question de presence survit", (eLong.fields ?? []).some((f) => f.value === PHRASE_PRESENCE));
  check("le lien du salon survit", (eLong.fields ?? []).some((f) => f.value.includes("<#1548023695648366692>")));

  // Une liste de presences qui deborderait d'un champ.
  const foule = Array.from({ length: 300 }, (_, i) => ({ nom: `joueuse-numero-${i + 1}` }));
  const champFoule = (messageDuRappel(mardi.flatMap((j) => j.occurrences)[0], "2026-09-15", foule)
    .embeds[0].fields ?? []).find((f) => f.name.includes("annoncée"));
  check("300 presences tiennent dans un champ", (champFoule?.value.length ?? 0) <= LIMITES.valeurChamp,
        `${champFoule?.value.length} caracteres`);
  check("coupees a la frontiere d'un nom, en disant combien il en manque",
        /… et \d+ autres$/.test(champFoule?.value ?? ""), (champFoule?.value ?? "").slice(-40));
  check("et le compte du titre reste exact", champFoule?.name.includes("300 présentes") === true);

  // `tailleEncadre` doit compter TOUT ce que Discord compte : titre,
  // description, noms et valeurs de champ, pied. Sinon le plafond de 6000 ment.
  const construit = {
    title: "a".repeat(10), description: "b".repeat(20),
    fields: [{ name: "c".repeat(30), value: "d".repeat(40) }], footer: { text: "e".repeat(50) },
  };
  check("tailleEncadre compte titre, description, champs et pied", tailleEncadre(construit) === 150,
        String(tailleEncadre(construit)));

  // Vingt annulations le meme jour : chaque champ etait borne, pas le total.
  const vingt = Array.from({ length: 20 }, (_, i) => ({
    ...annulee.flatMap((j) => j.occurrences)[0],
    key: `slot-${100 + i}-2026-09-15`,
    title: "T".repeat(191),
    reason: "R".repeat(191),
  }));
  const mVingt = messageAucuneSeance("2026-09-15", "2026-09-15",
    { annulees: vingt, prochaine: mardi.flatMap((j) => j.occurrences)[0], salonPresences: "1548023695648366692" });
  const eVingt = mVingt.embeds[0];
  check("vingt annulations tiennent sous 6000", tailleEncadre(eVingt) <= LIMITES.total, `${tailleEncadre(eVingt)} caracteres`);
  check("celles qui ne tiennent pas sont comptees, pas tues",
        (eVingt.fields ?? []).some((f) => /et \d+ autres séances annulées/.test(f.value)));
  check("la prochaine seance et le lien survivent aux annulations",
        (eVingt.fields ?? []).some((f) => f.name === "Prochaine séance") &&
        (eVingt.fields ?? []).some((f) => f.value.includes("<#1548023695648366692>")));

  // Toutes les limites, sur tous les messages fabriques ici.
  const tous: MessageDiscord[] = [
    mLong,
    messageDuRappel(mardi.flatMap((j) => j.occurrences)[0], "2026-09-15", foule),
    messageAucuneSeance("2026-09-16", "2026-09-16", { annulees: annulee.flatMap((j) => j.occurrences) }),
  ];
  const respecte = tous.every((msg) =>
    msg.embeds.every((x) =>
      x.title.length <= LIMITES.titre &&
      (x.description?.length ?? 0) <= LIMITES.description &&
      (x.fields ?? []).length <= 25 &&
      (x.fields ?? []).every((f) => f.name.length <= LIMITES.nomChamp && f.value.length <= LIMITES.valeurChamp && f.value.length > 0) &&
      tailleEncadre(x) <= LIMITES.total,
    ),
  );
  check("aucun champ vide, aucune limite depassee, sur aucun message", respecte);
}

console.log("");
console.log("L'INSTANT VECU ICI");
check("18h a Paris en ete",
      JSON.stringify(maintenantIci(new Date("2026-09-15T16:00:00Z"))) ===
      JSON.stringify({ date: "2026-09-15", heure: "18:00" }));
check("18h a Paris en hiver",
      JSON.stringify(maintenantIci(new Date("2026-01-13T17:00:00Z"))) ===
      JSON.stringify({ date: "2026-01-13", heure: "18:00" }));
check("minuit se lit 00:00 et non 24:00",
      maintenantIci(new Date("2026-09-14T22:00:00Z")).heure === "00:00");
{
  // Le piege que la comparaison en UTC ferait tomber : a 16h UTC, le rappel est
  // du en ete (18h a Paris) mais pas en hiver (17h a Paris).
  const ete = seances(rappelsDus(maintenantIci(new Date("2026-09-15T16:00:00Z")), mardi, RIEN));
  const hiver = seances(rappelsDus(
    maintenantIci(new Date("2026-01-13T16:00:00Z")),
    resolveWeek("2026-01-12", [], [ov({ id: 8, date: "2026-01-13", startTime: "21:00" })]),
    RIEN,
  ));
  check("16h UTC en ete : du (18h ici)", ete.length === 1);
  check("16h UTC en hiver : pas encore (17h ici)", hiver.length === 0);
}

console.log("");
console.log("LES REACTIONS DE PRESENCE");
{
  const o = mardi.flatMap((j) => j.occurrences)[0];
  check("un rappel de seance pose les trois reactions, dans l'ordre",
        JSON.stringify(messageDuRappel(o, "2026-09-15").reactions) === JSON.stringify(["✅", "❌", "❓"]));
  check("un soir sans seance n'en pose aucune",
        messageAucuneSeance("2026-09-16", "2026-09-16").reactions === undefined);
  check("une annulation n'en pose aucune",
        messageAucuneSeance("2026-09-15", "2026-09-15",
          { annulees: annulee.flatMap((j) => j.occurrences) }).reactions === undefined);

  // La phrase est fabriquee depuis la meme liste : elle annonce exactement ce que
  // le bot pose, dans le meme ordre.
  const positions = PRESENCE.map((p) => PHRASE_PRESENCE.indexOf(p.emoji));
  check("la phrase annonce chaque reaction posee, dans le meme ordre",
        positions.every((pos) => pos >= 0) && positions.every((pos, i) => i === 0 || pos > positions[i - 1]));
}

/** Un faux Discord : chaque appel prend la reponse suivante de la liste. */
function fauxDiscord(reponses: (() => Response)[]) {
  const appels: { url: string; method?: string }[] = [];
  const attentes: number[] = [];
  let i = 0;
  const dependances = {
    fetch: (async (url: string | URL | Request, init?: RequestInit) => {
      appels.push({ url: String(url), method: init?.method });
      const reponse = reponses[Math.min(i, reponses.length - 1)];
      i++;
      return reponse();
    }) as typeof fetch,
    attendre: async (ms: number) => {
      attentes.push(ms);
    },
  };
  return { dependances, appels, attentes };
}

const ok = () => new Response(null, { status: 204 });
const refus = () => new Response(JSON.stringify({ message: "Missing Permissions", code: 50013 }), { status: 403 });
const limite = (s: number) => () => new Response(JSON.stringify({ retry_after: s }), { status: 429 });
const cible = { salon: "111", messageId: "222", token: "t" };

async function reactions() {
  {
    const d = fauxDiscord([ok]);
    const r = await ajouterReactions(cible, ["✅", "❌", "❓"], d.dependances);
    check("tout passe : les trois sont posees", r.ajoutees.length === 3 && r.echecs.length === 0);
    check("dans l'ordre, une par une", d.appels.map((a) => decodeURIComponent(a.url.split("/reactions/")[1])).join("") === "✅/@me❌/@me❓/@me");
    check("avec la methode PUT", d.appels.every((a) => a.method === "PUT"));
    check("l'emoji est encode dans l'adresse, sinon Discord repond Unknown Emoji",
          d.appels[0].url.includes("/reactions/%E2%9C%85/@me"), d.appels[0].url.split("/messages/")[1]);
    check("sur le bon message du bon salon", d.appels[0].url.includes("/channels/111/messages/222/"));
    check("une pause entre deux reactions, jamais avant la premiere",
          d.attentes.length === 2 && d.attentes.every((ms) => ms > 0));
  }

  {
    // La propriete qui compte le plus : un refus ne leve pas. S'il levait, la
    // route rendrait la reservation et repostrait le message entier.
    const d = fauxDiscord([refus]);
    let leve = false;
    let r: Awaited<ReturnType<typeof ajouterReactions>> | null = null;
    try {
      r = await ajouterReactions(cible, ["✅", "❌", "❓"], d.dependances);
    } catch {
      leve = true;
    }
    check("un refus de permission NE LEVE PAS", !leve);
    check("il est rapporte, reaction par reaction", r?.echecs.length === 3 && r.ajoutees.length === 0);
    check("avec le code de Discord", r?.echecs[0].raison.startsWith("403") === true, r?.echecs[0].raison ?? "");
  }

  {
    const d = fauxDiscord([() => { throw new Error("reseau coupe"); }]);
    let leve = false;
    let r: Awaited<ReturnType<typeof ajouterReactions>> | null = null;
    try {
      r = await ajouterReactions(cible, ["✅"], d.dependances);
    } catch {
      leve = true;
    }
    check("une panne reseau NE LEVE PAS non plus", !leve && r?.echecs[0].raison === "reseau coupe");
  }

  {
    // L'exception d'un en-tête invalide CITE le jeton : il ne doit jamais ressortir dans le rapport.
    const d = fauxDiscord([() => { throw new TypeError('Headers.append: "Bot JETON-SECRET-12345" is an invalid header value.'); }]);
    const r = await ajouterReactions({ ...cible, token: "JETON-SECRET-12345" }, ["✅"], d.dependances);
    check("le jeton n'est jamais rapporte en clair", !JSON.stringify(r).includes("JETON-SECRET-12345") && r.echecs[0].raison.includes("***"), r.echecs[0]?.raison);
  }

  {
    // Limite de debit raisonnable : on attend ce que Discord demande, puis on reessaie.
    const d = fauxDiscord([limite(0.5), ok]);
    const r = await ajouterReactions(cible, ["✅"], d.dependances);
    check("limite de debit courte : on attend ce que Discord demande", d.attentes.includes(500), JSON.stringify(d.attentes));
    check("puis la reaction passe", r.ajoutees.length === 1 && d.appels.length === 2);
  }

  {
    // Limite de debit deraisonnable : on n'immobilise pas la tache planifiee.
    const d = fauxDiscord([limite(30)]);
    const r = await ajouterReactions(cible, ["✅"], d.dependances);
    check("limite de debit trop longue : on renonce au lieu de bloquer",
          r.echecs.length === 1 && d.appels.length === 1 && !d.attentes.some((ms) => ms > 3000));
  }

  {
    // « Ne leve jamais » par CONSTRUCTION, et non par chance : meme une attente
    // qui rejette — ce que le code par defaut ne fait pas — ne doit rien propager.
    const d = fauxDiscord([ok]);
    d.dependances.attendre = async () => { throw new Error("attente cassee"); };
    let leve = false;
    let r: Awaited<ReturnType<typeof ajouterReactions>> | null = null;
    try {
      r = await ajouterReactions(cible, ["✅", "❌", "❓"], d.dependances);
    } catch {
      leve = true;
    }
    check("meme une attente qui rejette NE LEVE PAS", !leve);
    check("la premiere passe, les suivantes sont rapportees",
          r?.ajoutees.join("") === "✅" && r.echecs.length === 2);
  }

  {
    // Un abandon sur limite de debit doit dire combien Discord demandait.
    const d = fauxDiscord([limite(30)]);
    const r = await ajouterReactions(cible, ["✅"], d.dependances);
    check("un abandon sur limite de debit garde le delai demande",
          r.echecs[0]?.raison.includes("30 s") === true, r.echecs[0]?.raison ?? "");
  }

  {
    // Chaque requete porte un delai maximal et l'en-tete exige par Discord.
    const vus: RequestInit[] = [];
    const d = {
      fetch: (async (_url: string | URL | Request, init?: RequestInit) => {
        vus.push(init ?? {});
        return new Response(null, { status: 204 });
      }) as typeof fetch,
      attendre: async () => {},
    };
    await ajouterReactions(cible, ["✅"], d);
    check("chaque requete a un delai maximal", vus[0]?.signal instanceof AbortSignal);
    check("et l'en-tete User-Agent exige par Discord",
          (vus[0]?.headers as Record<string, string>)?.["User-Agent"]?.startsWith("DiscordBot (") === true);

    // Le format complet « DiscordBot (url, version) », sans adresse déclarée comme avec elle.
    const forme = /^DiscordBot \(https?:\/\/[^\s,()]+, \d+(\.\d+)*\)$/;
    check("User-Agent : forme DiscordBot (url, version) sans adresse declaree", forme.test(userAgent({})));
    check("User-Agent : suit l'adresse declaree, sans chemin ni barre finale",
          userAgent({ SITE_URL: "https://exemple.fr/chemin/" }) === "DiscordBot (https://exemple.fr, 1.0)");
  }

  {
    // Un echec au milieu n'empeche pas les suivantes.
    const d = fauxDiscord([ok, refus, ok]);
    const r = await ajouterReactions(cible, ["✅", "❌", "❓"], d.dependances);
    check("un echec au milieu n'arrete pas les suivantes",
          r.ajoutees.join("") === "✅❓" && r.echecs.map((e) => e.emoji).join("") === "❌");
  }
}

{
  // Le verdict d'un passage de la tâche planifiée : la route répond 200 même quand un
  // envoi a échoué, c'est donc ici que l'échec doit se voir.
  const ligne = (etat: string, extra: Record<string, unknown> = {}) => ({
    cle: "slot-1-2026-09-15", titre: "Dressage", mention: "@everyone", etat, ...extra,
  });
  const passage = (rapport: unknown[], extra: Record<string, unknown> = {}) =>
    verdictDuPassage(200, { dus: rapport.length, envoyes: 0, essai: false, rapport, ...extra });

  check("passage : rien a rappeler n'est pas un echec",
        !verdictDuPassage(200, { dus: 0, envoyes: 0, essai: false }).echec);
  check("passage : un rappel envoye n'est pas un echec", !passage([ligne("envoye")]).echec);
  check("passage : deja reserve (un autre passage l'a pris) n'est pas un echec",
        !passage([ligne("deja-reserve")]).echec);
  check("passage : l'essai a blanc n'est pas un echec", !passage([ligne("essai")], { essai: true }).echec);
  for (const etat of ["echec", "echec-reservation", "envoye-sans-encadre", "envoye-sans-mention"]) {
    check(`passage : « ${etat} » rend le passage rouge`, passage([ligne(etat)]).echec);
  }
  check("passage : un seul echec parmi des succes suffit",
        passage([ligne("envoye"), ligne("echec", { detail: "Discord a répondu 403" })]).echec);
  check("passage : le detail de l'echec est ecrit dans le journal",
        passage([ligne("echec", { detail: "Discord a répondu 403" })]).lignes.some((l) => l.includes("403")));
  check("passage : des reactions non posees rendent le passage rouge",
        passage([ligne("envoye", { reactions: { ajoutees: [], echecs: [{ emoji: "✅", raison: "403" }] } })]).echec);
  check("passage : des reactions toutes posees ne le rendent pas rouge",
        !passage([ligne("envoye", { reactions: { ajoutees: ["✅"], echecs: [] } })]).echec);
  check("passage : la mention est ecrite en clair, « personne » sinon",
        passage([ligne("envoye", { mention: null })]).lignes.some((l) => l.includes("mention : personne")));

  check("passage : 401 est un echec qui nomme le secret",
        verdictDuPassage(401, { erreur: "Non autorisé." }).echec &&
          verdictDuPassage(401, { erreur: "Non autorisé." }).lignes[0].includes("CRON_SECRET"));
  check("passage : 503 est un echec, et dit que rien n'a ete poste",
        verdictDuPassage(503, { erreur: "Emploi du temps illisible." }).echec &&
          verdictDuPassage(503, { erreur: "Emploi du temps illisible." }).lignes[0].includes("rien n'a été posté"));
  check("passage : 500 sans corps lisible est un echec", verdictDuPassage(500, null).echec);
  check("passage : un 200 qui n'est pas le rapport (page d'un autre service) est un echec",
        verdictDuPassage(200, null).echec && verdictDuPassage(200, { ok: true }).echec);
}

reactions().then(() => {
  console.log("");
  console.log(ko === 0 ? "=> TOUT PASSE" : `=> ${ko} ECHEC(S)`);
  process.exit(ko === 0 ? 0 : 1);
});
