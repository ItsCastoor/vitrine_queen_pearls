import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getIronSession, sealData, unsealData } from "iron-session";
import { CompteurSemaine } from "@/components/espace/CompteurSemaine";
import { GraphiqueSemaines } from "@/components/espace/GraphiqueSemaines";
import { messageDe } from "@/lib/messages";
import { avecReprise, estInterblocage } from "@/lib/membre/reprise";
import { cleDeSessionMembre, COOKIE_MEMBRE, DUREE_SESSION_MEMBRE, optionsSessionMembre } from "@/lib/membre/cle";
import {
  barresParSemaine,
  bilanDesBarres,
  calendrier,
  formeDuJour,
  hautDeLEchelle,
  lundisDuCalendrier,
  moisDe,
  moisDecale,
  resumeDuMois,
} from "@/lib/membre/graphiques";
import { INFOS_PRIVEES, lireInfosPrivees } from "@/lib/membre/infos";
import { etatValide, identiteDiscord, nouvelEtat, urlAutorisation } from "@/lib/membre/oauth";
import {
  DESCRIPTION_MAX,
  adressePresences,
  basculePermise,
  libelleActivite,
  lireIntention,
  normaliserTexte,
  phraseHorsProgramme,
  phraseRepos,
  refusDeBascule,
  semaineDuMembre,
  validerDescription,
  vueDeLaSemaine,
  type LigneActivite,
} from "@/lib/membre/regles";
import { etatCompteur } from "@/lib/presences/compteur";
import {
  activitesDeLaSemaine,
  bilanSemaine,
  programmeDeLaSemaine,
  semainesGlissantes,
  type ProgrammeSemaine,
} from "@/lib/presences/core";
import { motDuStatut, suiviDesSemaines, type StatutSemaine } from "@/lib/presences/suivi";
import type { DaySchedule, Occurrence } from "@/lib/schedule/core";

/**
 * Tests de l'espace membre. `npm run test:espace`.
 *
 * Sans base ni reseau : la connexion Discord recoit un faux `fetch`, ce qui
 * permet d'essayer chaque refus — code refuse, jeton absent, portee manquante,
 * identifiant illisible, Discord muet — sans jamais appeler Discord. Les
 * presences et leurs graphiques se calculent sur un programme fabrique ici.
 */

let ko = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "OK   " : "ECHEC"}  ${label}${detail ? "  " + detail : ""}`);
  if (!ok) ko++;
};

const MARIE = "123456789012345678";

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

/** Une présence, rangée au jour de son activité (`presences.date`) : le passé figé s'en sert. */
const presence = (o: Pick<Occurrence, "key" | "date">) => ({ occurrenceKey: o.key, date: o.date });
const sansContexte = { arriveeLe: null, excusees: new Set<string>() };
/** `vueDeLaSemaine` quand personne d'autre n'est venu : les présences de tous sont les siennes. */
const vueSeule = (p: Omit<Parameters<typeof vueDeLaSemaine>[0], "presencesDeTous">) =>
  vueDeLaSemaine({ ...p, presencesDeTous: p.presences });

// tsx compile ce script en CommonJS : pas d'await au premier niveau.
async function main() {
  /* ─── Session membre ────────────────────────────────────────────────────── */

  console.log("Session membre");
  {
    const SECRET = "un-secret-de-session-de-plus-de-32-caracteres";
    const cle = cleDeSessionMembre(SECRET);
    check("cle derivee : 64 hexadecimaux, differente du secret de l'admin", /^[0-9a-f]{64}$/.test(cle) && cle !== SECRET);
    check("cle stable d'un appel a l'autre", cleDeSessionMembre(SECRET) === cle);
    check("autre secret, autre cle", cleDeSessionMembre(`${SECRET}!`) !== cle);

    // Le scenario de la revue : un cookie d'admin glisse sous qp_membre.
    const admin = await sealData({ adminId: 1, username: "admin", permissions: ["staff"] }, { password: SECRET });
    const luParLeMembre = await unsealData<Record<string, unknown>>(admin, { password: cle, ttl: DUREE_SESSION_MEMBRE });
    check("un cookie d'admin est illisible pour la session membre", Object.keys(luParLeMembre).length === 0);
    const membre = await sealData({ genre: "membre", discordUserId: MARIE }, { password: cle, ttl: DUREE_SESSION_MEMBRE });
    const luParLAdmin = await unsealData<Record<string, unknown>>(membre, { password: SECRET });
    check("un cookie de membre est illisible pour la session admin", Object.keys(luParLAdmin).length === 0);

    // La duree : 30 jours de sceau, pas les 14 d'iron-session par defaut.
    const maintenant = Date.now;
    const lireApres = async (jours: number) => {
      Date.now = () => maintenant() + jours * 86_400_000;
      try {
        return await unsealData<Record<string, unknown>>(membre, { password: cle, ttl: DUREE_SESSION_MEMBRE });
      } finally {
        Date.now = maintenant;
      }
    };
    check("session encore valide au 29e jour", (await lireApres(29)).discordUserId === MARIE);
    check("session expiree au 31e jour", Object.keys(await lireApres(31)).length === 0);

    // Le cookie ecrit : attributs, et duree coherente avec le sceau.
    const ecrits: { nom: string; valeur: string; options: Record<string, unknown> }[] = [];
    const store = {
      get: (nom: string) => (nom === COOKIE_MEMBRE ? { name: nom, value: admin } : undefined),
      set: (nom: string, valeur: string, options?: Record<string, unknown>) => {
        ecrits.push({ nom, valeur, options: options ?? {} });
      },
    };
    const s = await getIronSession<Record<string, unknown>>(store as never, optionsSessionMembre(SECRET, true));
    check("ouverte sur un cookie d'admin : la session est vide", Object.keys(s).length === 0);
    s.genre = "membre";
    s.discordUserId = MARIE;
    await s.save();
    const o = ecrits[0]?.options ?? {};
    check("cookie qp_membre : httpOnly, lax, secure en production, chemin /",
          ecrits[0]?.nom === COOKIE_MEMBRE && o.httpOnly === true && o.sameSite === "lax" && o.secure === true && o.path === "/");
    check("le cookie vit 30 jours moins une minute (jamais plus que son sceau)", o.maxAge === DUREE_SESSION_MEMBRE - 60, `(${String(o.maxAge)})`);
    const relu = await unsealData<Record<string, unknown>>(ecrits[0]?.valeur ?? "", { password: cle, ttl: DUREE_SESSION_MEMBRE });
    check("le cookie ecrit ne porte QUE la session membre", relu.discordUserId === MARIE && !("adminId" in relu));
  }

  /* ─── Connexion Discord ─────────────────────────────────────────────────── */

  console.log("Connexion Discord");
  {
    const cfg = { clientId: "1415000000000000000", clientSecret: "secret", redirectUri: "https://exemple.fr/api/membre/discord/retour" };
    const url = new URL(urlAutorisation(cfg, "etat-123"));
    check("adresse d'autorisation chez discord.com", url.origin === "https://discord.com" && url.pathname === "/oauth2/authorize");
    check("seule la portee identify est demandee", url.searchParams.get("scope") === "identify");
    check("state et adresse de retour transmis",
          url.searchParams.get("state") === "etat-123" && url.searchParams.get("redirect_uri") === cfg.redirectUri);
    check("le secret ne part JAMAIS dans l'adresse", !url.toString().includes("secret"));

    const e1 = nouvelEtat();
    const e2 = nouvelEtat();
    check("state imprevisible (deux tirages differents, 43 caracteres)", e1 !== e2 && e1.length === 43);
    check("state identique : accepte", etatValide(e1, e1));
    check("state different : refuse", !etatValide(e1, e2));
    check("state absent du retour : refuse", !etatValide(null, e1));
    check("cookie absent (autre navigateur) : refuse", !etatValide(e1, undefined));
    check("deux vides : refuse", !etatValide("", ""));
    check("longueurs differentes : refuse sans lever", !etatValide("a", "ab"));

    type Reponse = { status: number; corps: unknown };
    const fauxDiscord = (jeton: Reponse, moi: Reponse) => {
      const appels: { url: string; init: RequestInit }[] = [];
      const fetcher = async (u: string, init: RequestInit) => {
        appels.push({ url: u, init });
        const r = u.endsWith("/oauth2/token") ? jeton : moi;
        return new Response(JSON.stringify(r.corps), { status: r.status });
      };
      return { appels, fetcher };
    };
    const JETON_OK = { status: 200, corps: { access_token: "jeton", token_type: "Bearer", scope: "identify" } };
    const MOI_OK = { status: 200, corps: { id: MARIE, username: "marie_ssn", global_name: "Marie Moonlight" } };

    const a = fauxDiscord(JETON_OK, MOI_OK);
    const ok = await identiteDiscord("code", cfg, a.fetcher);
    check("parcours complet : identite lue", ok.ok && ok.identite.id === MARIE && ok.identite.pseudo === "Marie Moonlight");
    const corpsJeton = String(a.appels[0]?.init.body ?? "");
    check("le code s'echange cote serveur, avec le secret et la meme adresse de retour",
          a.appels[0]?.init.method === "POST" && corpsJeton.includes("client_secret=secret") &&
          corpsJeton.includes(`redirect_uri=${encodeURIComponent(cfg.redirectUri)}`) && corpsJeton.includes("grant_type=authorization_code"));
    check("le compte se lit avec le jeton recu",
          (a.appels[1]?.init.headers as Record<string, string>)?.Authorization === "Bearer jeton");

    const sansNom = await identiteDiscord("code", cfg, fauxDiscord(JETON_OK, { status: 200, corps: { id: MARIE, username: "marie_ssn", global_name: null } }).fetcher);
    check("sans nom d'affichage : le nom du compte", sansNom.ok && sansNom.identite.pseudo === "marie_ssn");

    const cas: [string, Reponse, Reponse][] = [
      ["code refuse par Discord (400)", { status: 400, corps: { error: "invalid_grant" } }, MOI_OK],
      ["reponse sans jeton", { status: 200, corps: { token_type: "Bearer", scope: "identify" } }, MOI_OK],
      ["portee identify non accordee", { status: 200, corps: { access_token: "j", token_type: "Bearer", scope: "email" } }, MOI_OK],
      ["type de jeton inattendu", { status: 200, corps: { access_token: "j", token_type: "Mac", scope: "identify" } }, MOI_OK],
      ["lecture du compte refusee (401)", JETON_OK, { status: 401, corps: {} }],
      ["identifiant en NOMBRE (arrondi au-dela de 2^53)", JETON_OK, { status: 200, corps: { id: 123456789012345680, username: "x" } }],
      ["identifiant trop court", JETON_OK, { status: 200, corps: { id: "1234", username: "x" } }],
    ];
    for (const [label, jeton, moi] of cas) {
      const r = await identiteDiscord("code", cfg, fauxDiscord(jeton, moi).fetcher);
      check(`refus : ${label}`, !r.ok, r.ok ? "" : `(${r.raison})`);
    }
    const panne = await identiteDiscord("code", cfg, async () => {
      throw new Error("reseau coupe");
    });
    check("Discord injoignable : refus, sans lever", !panne.ok);
    const illisible = await identiteDiscord("code", cfg, async () => new Response("<html>", { status: 200 }));
    check("reponse qui n'est pas du JSON : refus, sans lever", !illisible.ok);
  }

  /* ─── Presences ─────────────────────────────────────────────────────────── */

  // Semaine du lundi 2 au dimanche 8 novembre 2026, vue le mercredi 4 a midi.
  const LUNDI = "2026-11-02";
  const lun = occ({ key: "slot-1-2026-11-02", date: "2026-11-02", startTime: "20:00" });
  const merMatin = occ({ key: "slot-2-2026-11-04", date: "2026-11-04", startTime: "10:00", title: "Saut", category: "saut" });
  const merSoir = occ({
    key: "extra-7",
    date: "2026-11-04",
    startTime: "21:30",
    title: "Balade au clair de lune ",
    kind: "extra",
    slotId: null,
    overrideId: 7,
  });
  const jeuAnnulee = occ({ key: "slot-3-2026-11-05", date: "2026-11-05", cancelled: true, reason: "Pluie" });
  const dim = occ({ key: "event-4", date: "2026-11-08", startTime: "18:00", kind: "event", slotId: null, eventSlug: "gala", title: "Gala" });
  const semaine: DaySchedule[] = [
    { date: "2026-11-02", dayOfWeek: 1, occurrences: [lun] },
    { date: "2026-11-03", dayOfWeek: 2, occurrences: [] },
    { date: "2026-11-04", dayOfWeek: 3, occurrences: [merMatin, merSoir] },
    { date: "2026-11-05", dayOfWeek: 4, occurrences: [jeuAnnulee] },
    { date: "2026-11-06", dayOfWeek: 5, occurrences: [] },
    { date: "2026-11-07", dayOfWeek: 6, occurrences: [] },
    { date: "2026-11-08", dayOfWeek: 7, occurrences: [dim] },
  ];
  const activites = activitesDeLaSemaine(semaine);
  const MERCREDI_MIDI = { date: "2026-11-04", heure: "12:00" };

  console.log("Presences : la demande");
  {
    check("intention : seules « venir » et « retirer » sont lues",
          lireIntention("venir") === "venir" && lireIntention("retirer") === "retirer" &&
          [null, undefined, "", "Venir", "basculer", ["venir"], 1].every((v) => lireIntention(v) === null));

    check("adresse de la semaine courante : sans parametre", adressePresences(LUNDI, "2026-11-04") === "/espace");
    check("adresse d'une autre semaine : ?semaine=<lundi>",
          adressePresences("2026-11-09", "2026-11-04") === "/espace?semaine=2026-11-09");
    check("adresse avec code et activite, encodes",
          adressePresences("2026-11-09", "2026-11-04", { ok: "venir", activite: "a&b=c" }) ===
            "/espace?semaine=2026-11-09&ok=venir&activite=a%26b%3Dc");

    const permise = basculePermise(activites, "extra-7", MERCREDI_MIDI);
    check("activite a venir : bascule permise", permise.ok && permise.activite.key === "extra-7");
    const commencee = basculePermise(activites, lun.key, MERCREDI_MIDI);
    check("activite commencee : refus « commencee », avec l'activite pour la nommer",
          !commencee.ok && commencee.code === "commencee" && commencee.activite.key === lun.key);
    const pile = basculePermise(activites, merMatin.key, { date: "2026-11-04", heure: "10:00" });
    check("a l'heure pile du debut : deja commencee", !pile.ok && pile.code === "commencee");
    const avant = basculePermise(activites, merMatin.key, { date: "2026-11-04", heure: "09:59" });
    check("une minute avant : encore permise", avant.ok);
    const annulee = basculePermise(activites, jeuAnnulee.key, MERCREDI_MIDI);
    check("seance annulee : introuvable (hors du programme)", !annulee.ok && annulee.code === "introuvable");
    check("cle d'une autre semaine, inconnue, vide ou d'un autre type : introuvable, sans activite",
          ["slot-1-2026-11-09", "inconnue", "", null, undefined, 42, ["extra-7"]].every((v) => {
            const r = basculePermise(activites, v, MERCREDI_MIDI);
            return !r.ok && r.code === "introuvable" && !("activite" in r);
          }));

    // #18 : un refus ne disparait jamais avec le bouton qui l'affichait.
    const trop = refusDeBascule("commencee");
    check("refus « commencee » : la page se redessine (le bouton reste, verrouille, avec le message)",
          trop.redessiner && !trop.perimee && trop.message.startsWith("Trop tard"));
    const partie = refusDeBascule("introuvable");
    check("refus « introuvable » : PAS de redessin (le bouton serait parti), bouton retire, « Recharge la page »",
          !partie.redessiner && partie.perimee && partie.message.includes("Recharge la page") && !partie.message.includes("est à jour"));
    check("activite commencee qui reste annoncee : toujours une ligne « activite » (le meme composant)",
          semaineDuMembre(semaine, [presence(lun)], bilanSemaine(activites, [presence(lun)]), MERCREDI_MIDI)
            .jours.flatMap((j) => j.lignes)
            .some((l) => l.genre === "activite" && l.o.key === lun.key && l.commencee));

    check("libelle d'une activite (titre nettoye, jour, heure)",
          libelleActivite(merSoir) === "Balade au clair de lune, mercredi 4 novembre à 21h30", `(${libelleActivite(merSoir)})`);
    check("libelle d'une activite sans titre",
          libelleActivite(occ({ key: "x", date: "2026-11-02", title: "  " })) === "Activité, lundi 2 novembre à 20h");
  }

  console.log("Presences : le compteur");
  {
    const etat = (
      siennes: Occurrence[],
      maintenant = MERCREDI_MIDI,
      liste = activites,
      statut: StatutSemaine = maintenant.date > "2026-11-08" ? "jugee" : "en-cours",
    ) => etatCompteur(liste, bilanSemaine(liste, siennes.map(presence)), LUNDI, maintenant, statut);

    const rien = etat([]);
    check("aucune : 0 / 2, « Encore 2 activites a choisir »",
          rien.compte === 0 && rien.requis === 2 && !rien.atteint && rien.restantes === 2 && rien.exigee &&
          rien.phrase === "Encore 2 activités à choisir",
          `(${rien.phrase})`);
    const une = etat([merSoir]);
    check("une : 1 / 2, « Encore 1 activite a choisir »", une.compte === 1 && une.phrase === "Encore 1 activité à choisir", `(${une.phrase})`);
    const deux = etat([lun, merSoir]);
    check("deux : obligation remplie", deux.atteint && deux.compte === 2 && deux.phrase === "Obligation remplie");
    const trois = etat([lun, merSoir, dim]);
    check("trois : remplie, le compte dit 3", trois.atteint && trois.compte === 3);
    const horsProgramme = etat([jeuAnnulee, occ({ key: "extra-99", date: "2026-11-06" })]);
    check("annoncee a une seance annulee ou hors programme : ne compte pas", horsProgramme.compte === 0 && !horsProgramme.atteint);

    const dimancheSoir = etat([lun], { date: "2026-11-08", heure: "19:00" });
    check("plus rien d'ouvert, semaine pas finie : ne promet pas un choix impossible",
          !dimancheSoir.passee && dimancheSoir.restantes === 0 &&
          dimancheSoir.phrase === "Il en manque 1, et plus aucune activité n'est ouverte cette semaine", `(${dimancheSoir.phrase})`);
    const dimancheMidi = etat([], { date: "2026-11-08", heure: "12:00" });
    check("il en manque 2, il n'en reste qu'une : le dit",
          dimancheMidi.restantes === 1 && dimancheMidi.phrase === "Il en manque 2, et il ne reste qu'une activité à choisir cette semaine",
          `(${dimancheMidi.phrase})`);
    const lundiSuivant = etat([lun], { date: "2026-11-09", heure: "08:00" });
    check("semaine passee et jugee : « il en a manque 1 »",
          lundiSuivant.passee && lundiSuivant.exigee && lundiSuivant.phrase === "Semaine terminée : il en a manqué 1",
          `(${lundiSuivant.phrase})`);
    check("semaine passee mais remplie : remplie",
          etat([lun, merMatin], { date: "2026-11-20", heure: "08:00" }).phrase === "Obligation remplie");
    check("une activite deja choisie ne compte pas parmi celles qui restent", etat([dim]).restantes === 1);
    check("semaine sans activite : le dit, sans rien reclamer",
          etat([], MERCREDI_MIDI, []).phrase === "Aucune activité au programme pour l'instant" &&
          etat([], { date: "2026-11-30", heure: "08:00" }, []).phrase === "Aucune activité n'était au programme");

    // #8 / #20 : une semaine que l'admin n'exige pas n'est jamais un manque, ni en
    // mots ni en couleur (`exigee` faux : le compteur reste neutre).
    const apres = { date: "2026-11-09", heure: "08:00" };
    for (const statut of ["avant", "arrivee", "excusee", "sans-activite"] as const) {
      const e = etat([lun], apres, activites, statut);
      check(`semaine passee « ${statut} » : neutre, avec le mot de l'admin, jamais « il en a manque »`,
            !e.exigee && e.phrase === motDuStatut(statut) && !e.phrase.includes("manqu"), `(${e.phrase})`);
    }
    // M1 : remplie ne rend pas une semaine non exigee « remplie ». Le compteur dit la
    // meme chose que le graphique (barre creuse « arrivee »), jamais l'inverse.
    for (const statut of ["avant", "arrivee", "excusee", "sans-activite"] as const) {
      const remplie = etat([lun, merMatin], apres, activites, statut);
      check(`semaine « ${statut} » mais remplie : neutre, mot de l'admin, pas « Obligation remplie »`,
            remplie.atteint && !remplie.exigee && remplie.phrase === motDuStatut(statut), `(${remplie.phrase})`);
    }
    const compteur = (e: ReturnType<typeof etat>, courante = false) =>
      renderToStaticMarkup(createElement(CompteurSemaine, { etat: e, courante }));
    const recrueRemplie = compteur(etat([lun, merMatin], MERCREDI_MIDI, activites, "arrivee"), true);
    check("compteur d'une recrue arrivee, 2 presences : ni coche ✓, ni accent, la phrase de l'admin",
          !recrueRemplie.includes("✓") && !recrueRemplie.includes("text-gold-light") && !recrueRemplie.includes("border-gold/60") &&
          !recrueRemplie.includes("bg-gold") && recrueRemplie.includes("text-mist") &&
          // React echappe l'apostrophe dans le HTML : on compare au texte echappe.
          recrueRemplie.includes(motDuStatut("arrivee")!.replaceAll("'", "&#x27;")));
    const exigeeRemplie = compteur(etat([lun, merMatin]), true);
    check("compteur d'une semaine EXIGEE remplie : la coche ✓ et l'accent restent",
          exigeeRemplie.includes("✓") && exigeeRemplie.includes("text-gold-light") && exigeeRemplie.includes("border-gold/60"));
    const exigeeManquee = compteur(etat([lun]), true);
    check("compteur d'une semaine exigee non remplie : ni coche, ni etat neutre",
          !exigeeManquee.includes("✓") && !exigeeManquee.includes("border-mist/25"));
    const aVenir = etat([], { date: "2026-10-28", heure: "12:00" }, activites, "a-venir");
    check("semaine a venir : exigee, « Encore 2 activites a choisir »", aVenir.exigee && aVenir.phrase === "Encore 2 activités à choisir",
          `(${aVenir.phrase})`);
  }

  console.log("Presences : la semaine jugee comme par l'admin");
  {
    const vue = (
      siennes: { occurrenceKey: string; date: string }[],
      maintenant: { date: string; heure: string },
      contexte: { arriveeLe: string | null; excusees: Set<string> } = sansContexte,
      jours: DaySchedule[] = semaine,
    ) => vueSeule({ lundi: LUNDI, jours, presences: siennes, contexte, maintenant });
    const LUNDI_SUIVANT = { date: "2026-11-09", heure: "08:00" };

    const recrue = vue([], MERCREDI_MIDI, { arriveeLe: "2026-11-03", excusees: new Set() });
    check("recrue arrivee cette semaine : « Semaine d'arrivee », non exigee",
          recrue.statut === "arrivee" && !recrue.compteur.exigee && recrue.compteur.phrase === motDuStatut("arrivee"),
          `(${recrue.statut} / ${recrue.compteur.phrase})`);
    const pasArrivee = vue([], { date: "2026-11-25", heure: "08:00" }, { arriveeLe: "2026-11-20", excusees: new Set() });
    check("semaine d'avant l'arrivee : non exigee", pasArrivee.statut === "avant" && !pasArrivee.compteur.exigee);
    const excusee = vue([], LUNDI_SUIVANT, { arriveeLe: "2026-10-01", excusees: new Set([LUNDI]) });
    check("semaine excusee (« abs » chez l'admin) : jamais « il en a manque 2 »",
          excusee.statut === "excusee" && !excusee.compteur.exigee && excusee.compteur.phrase === motDuStatut("excusee"),
          `(${excusee.compteur.phrase})`);
    const jugee = vue([presence(lun)], LUNDI_SUIVANT, { arriveeLe: "2026-10-01", excusees: new Set() });
    check("semaine ordinaire terminee : jugee, « il en a manque 1 »",
          jugee.statut === "jugee" && jugee.compteur.exigee && jugee.compteur.phrase === "Semaine terminée : il en a manqué 1",
          `(${jugee.compteur.phrase})`);
    const uneSeule: DaySchedule[] = semaine.map((j) => ({ ...j, occurrences: j.occurrences.filter((o) => o.key === lun.key) }));
    const pauvre = vue([], LUNDI_SUIVANT, { arriveeLe: "2026-10-01", excusees: new Set() }, uneSeule);
    check("moins de 2 activites au programme : non exigee, comme chez l'admin",
          pauvre.statut === "sans-activite" && !pauvre.compteur.exigee && pauvre.compteur.phrase === motDuStatut("sans-activite"),
          `(${pauvre.compteur.phrase})`);
    const sansFiche = vue([], LUNDI_SUIVANT);
    check("sans arrivee connue : jugee, comme la ligne de l'admin", sansFiche.statut === "jugee" && sansFiche.compteur.exigee);

    // M2 : une semaine de 2 activites dont l'une est mise au repos APRES COUP garde son
    // verdict, vue par une membre qui n'y est pas venue. Le mercredi 4 a 21 h 30 a eu lieu
    // (d'autres y etaient) puis est passe en « Repos » : il ne reste qu'UNE activite au
    // programme recalcule, et seules les presences des AUTRES disent qu'il y en avait deux.
    const deuxActivites: DaySchedule[] = semaine.map((j) => ({
      ...j,
      occurrences: j.occurrences.filter((o) => o.key === lun.key || o.key === merSoir.key),
    }));
    const mercrediEnRepos: DaySchedule[] = deuxActivites.map((j) => ({
      ...j,
      occurrences: j.occurrences.map((o) => (o.key === merSoir.key ? { ...o, category: "repos" } : o)),
    }));
    const lesAutres = [presence(lun), presence(merSoir)];
    const contexteInstallee = { arriveeLe: "2026-10-01", excusees: new Set<string>() };
    const vueDe = (siennes: { occurrenceKey: string; date: string }[], presencesDeTous?: typeof siennes) =>
      vueDeLaSemaine({
        lundi: LUNDI,
        jours: mercrediEnRepos,
        presences: siennes,
        presencesDeTous: presencesDeTous ?? siennes,
        contexte: contexteInstallee,
        maintenant: LUNDI_SUIVANT,
      });
    const jamaisVenue = vueDe([], lesAutres);
    check("2 activites dont une mise au repos apres coup : « jugee » pour celle qui n'est pas venue, comme chez l'admin",
          jamaisVenue.statut === "jugee" && jamaisVenue.compteur.exigee &&
          jamaisVenue.compteur.phrase === "Semaine terminée : il en a manqué 2",
          `(${jamaisVenue.statut} / ${jamaisVenue.compteur.phrase})`);
    const venueAuxDeux = vueDe(lesAutres, lesAutres);
    check("et « jugee », minimum atteint, pour celle qui est venue aux deux (passe fige)",
          venueAuxDeux.statut === "jugee" && venueAuxDeux.compteur.atteint && venueAuxDeux.compteur.phrase === "Obligation remplie",
          `(${venueAuxDeux.statut} / ${venueAuxDeux.compteur.phrase})`);
    const sansLesAutres = vueDe([]);
    check("sans les presences des autres, le calcul se rabattrait sur « non exigee » (d'ou le champ obligatoire)",
          sansLesAutres.statut === "sans-activite");
  }

  console.log("Presences : la liste dit ce que dit le compteur");
  {
    const lignesDu = (s: ReturnType<typeof semaineDuMembre>, date: string): LigneActivite[] =>
      s.jours.find((j) => j.date === date)?.lignes ?? [];
    const cleDe = (l: LigneActivite) => (l.genre === "retiree" ? l.cle : l.o.key);

    // #7 / #17 : un « Repos » n'est pas une activite, il ne recoit pas de bouton.
    const reposMar = occ({ key: "slot-5-2026-11-03", date: "2026-11-03", title: "Repos", category: "repos", startTime: "00:00" });
    const reposSam = occ({ key: "slot-6-2026-11-07", date: "2026-11-07", title: "Repos", category: "repos", startTime: "00:00" });
    const avecRepos: DaySchedule[] = semaine.map((j) =>
      j.date === "2026-11-03" ? { ...j, occurrences: [reposMar] } : j.date === "2026-11-07" ? { ...j, occurrences: [reposSam] } : j,
    );
    const sansAnnonce = vueSeule({ lundi: LUNDI, jours: avecRepos, presences: [], contexte: sansContexte, maintenant: MERCREDI_MIDI });
    const toutes = sansAnnonce.semaine.jours.flatMap((j) => j.lignes);
    check("Repos : aucune ligne « activite » (donc aucun bouton « Je viens »)",
          !toutes.some((l) => l.genre === "activite" && (l.o.key === reposMar.key || l.o.key === reposSam.key)));
    check("Repos sans annonce : ne s'affiche pas", lignesDu(sansAnnonce.semaine, "2026-11-03").length === 0);
    check("Repos : l'action le refuserait aussi (meme critere)",
          (() => {
            const r = basculePermise(activitesDeLaSemaine(avecRepos), reposSam.key, MERCREDI_MIDI);
            return !r.ok && r.code === "introuvable";
          })());
    check("les activites de la semaine ne comptent pas les Repos", sansAnnonce.semaine.activites === activites.length);

    const queDuRepos: DaySchedule[] = semaine.map((j) => ({ ...j, occurrences: j.date === "2026-11-07" ? [reposSam] : [] }));
    const semaineDeRepos = vueSeule({ lundi: LUNDI, jours: queDuRepos, presences: [], contexte: sansContexte, maintenant: MERCREDI_MIDI });
    check("semaine de Repos seulement : etat vide (0 activite), aucune ligne, compteur « Aucune activite »",
          semaineDeRepos.semaine.activites === 0 && semaineDeRepos.semaine.jours.length === 0 &&
          semaineDeRepos.compteur.phrase === "Aucune activité au programme pour l'instant",
          `(${semaineDeRepos.compteur.phrase})`);

    const annonceeAuRepos = vueSeule({
      lundi: LUNDI,
      jours: avecRepos,
      presences: [presence(reposMar), presence(reposSam)],
      contexte: sansContexte,
      maintenant: MERCREDI_MIDI,
    });
    const mar = lignesDu(annonceeAuRepos.semaine, "2026-11-03")[0];
    const sam = lignesDu(annonceeAuRepos.semaine, "2026-11-07")[0];
    check("seance a venir devenue Repos, annoncee : dite, et ne compte plus",
          sam?.genre === "repos" && !sam.compte, `(${sam?.genre})`);
    check("seance passee devenue Repos, annoncee : dite, et compte encore (passe fige)",
          mar?.genre === "repos" && mar.compte && annonceeAuRepos.compteur.compte === 1, `(${annonceeAuRepos.compteur.compte})`);

    // M6 : le passe se fige au JOUR, pas a l'heure. Le mercredi a 10 h, la seance du matin
    // a deja eu lieu ; passee en « Repos » depuis, elle dirait « ne compte plus » aujourd'hui
    // et « compte toujours » demain. Le texte du jour meme ne tranche pas.
    const reposMer = occ({ key: "slot-7-2026-11-04", date: "2026-11-04", title: "Repos", category: "repos", startTime: "10:00" });
    const mercrediRepos: DaySchedule[] = semaine.map((j) =>
      j.date === "2026-11-04" ? { ...j, occurrences: [reposMer, merSoir] } : j,
    );
    const reposDuJour = vueSeule({
      lundi: LUNDI,
      jours: mercrediRepos,
      presences: [presence(reposMer)],
      contexte: sansContexte,
      maintenant: MERCREDI_MIDI,
    });
    const mer = lignesDu(reposDuJour.semaine, "2026-11-04").find((l) => l.genre === "repos");
    check("Repos d'AUJOURD'HUI ou la personne s'etait annoncee : ligne « repos », qui ne compte pas encore",
          mer?.genre === "repos" && !mer.compte && reposDuJour.compteur.compte === 0, `(${mer?.genre})`);
    const texteDuJour = mer?.genre === "repos" ? phraseRepos(mer.compte, mer.o.date, MERCREDI_MIDI.date) : "";
    check("son texte ne dit pas « ne compte plus » : comptee ou non a partir de demain, selon le programme",
          texteDuJour.includes("à partir de demain, selon le programme") && !texteDuJour.includes("ne compte plus") &&
          !texteDuJour.includes("compte toujours"), `(${texteDuJour})`);
    check("Repos a venir : toujours « ne compte plus »",
          phraseRepos(false, "2026-11-07", "2026-11-04").includes("cette présence ne compte plus"));
    check("Repos passe : toujours « compte toujours »",
          phraseRepos(true, "2026-11-03", "2026-11-04").includes("ta présence compte toujours"));
    check("le lendemain, la meme ligne dit « compte toujours » (la regle commune n'a pas change)",
          (() => {
            const demain = vueSeule({
              lundi: LUNDI,
              jours: mercrediRepos,
              presences: [presence(reposMer)],
              contexte: sansContexte,
              maintenant: { date: "2026-11-05", heure: "08:00" },
            });
            const l = lignesDu(demain.semaine, "2026-11-04").find((x) => x.genre === "repos");
            return l?.genre === "repos" && l.compte && demain.compteur.compte === 1;
          })());

    // #6 : le passe fige. Le creneau du lundi a quitte le programme depuis (deplace,
    // supprime) : la presence faite ce lundi compte encore, et la liste la montre.
    const sansLundi: DaySchedule[] = semaine.map((j) => ({ ...j, occurrences: j.occurrences.filter((o) => o.key !== lun.key) }));
    const fige = vueSeule({
      lundi: LUNDI,
      jours: sansLundi,
      presences: [presence(lun), presence(merSoir)],
      contexte: sansContexte,
      maintenant: MERCREDI_MIDI,
    });
    check("passe fige : la presence du lundi compte encore, minimum atteint",
          fige.compteur.compte === 2 && fige.compteur.atteint, `(${fige.compteur.compte})`);
    const lundiFige = lignesDu(fige.semaine, "2026-11-02");
    check("passe fige : la liste montre la presence retiree du programme, le jour ou elle a eu lieu",
          lundiFige.length === 1 && lundiFige[0].genre === "retiree" && cleDe(lundiFige[0]) === lun.key);
    check("passe fige : rien n'est compte « hors programme »", fige.semaine.horsProgramme === 0);
    const compteesDansLaListe = fige.semaine.jours
      .flatMap((j) => j.lignes)
      .filter((l) => l.genre === "retiree" || (l.genre === "activite" && l.annoncee) || (l.genre === "repos" && l.compte)).length;
    check("la liste et le compteur disent le meme nombre", compteesDansLaListe === fige.compteur.compte, `(${compteesDansLaListe})`);

    const sansDimanche: DaySchedule[] = semaine.map((j) => ({ ...j, occurrences: j.occurrences.filter((o) => o.key !== dim.key) }));
    const aVenirRetiree = vueSeule({
      lundi: LUNDI,
      jours: sansDimanche,
      presences: [presence(dim)],
      contexte: sansContexte,
      maintenant: MERCREDI_MIDI,
    });
    check("activite A VENIR retiree du programme : ne compte pas, pas de ligne, comptee « hors programme »",
          aVenirRetiree.compteur.compte === 0 && lignesDu(aVenirRetiree.semaine, "2026-11-08").length === 0 &&
          aVenirRetiree.semaine.horsProgramme === 1);
    check("... et ce n'est pas une presence d'aujourd'hui",
          aVenirRetiree.semaine.horsProgrammeAujourdHui === 0 &&
          phraseHorsProgramme(aVenirRetiree.semaine.horsProgramme, aVenirRetiree.semaine.horsProgrammeAujourdHui)?.endsWith("elle ne compte pas.") === true);

    // M6 : une activite retiree du programme AUJOURD'HUI n'a pas encore de ligne « retiree »
    // (le passe ne se fige qu'au jour suivant) : elle tombe dans « hors programme », que le
    // texte ne dit plus « ne compte pas » pour le jour meme.
    const sansMerSoir: DaySchedule[] = semaine.map((j) => ({ ...j, occurrences: j.occurrences.filter((o) => o.key !== merSoir.key) }));
    const retireeDuJour = vueSeule({
      lundi: LUNDI,
      jours: sansMerSoir,
      presences: [presence(merSoir)],
      contexte: sansContexte,
      maintenant: MERCREDI_MIDI,
    });
    const texteRetireeDuJour = phraseHorsProgramme(retireeDuJour.semaine.horsProgramme, retireeDuJour.semaine.horsProgrammeAujourdHui) ?? "";
    check("activite retiree du programme AUJOURD'HUI : comptee « hors programme » mais dite d'aujourd'hui",
          retireeDuJour.compteur.compte === 0 && retireeDuJour.semaine.horsProgramme === 1 && retireeDuJour.semaine.horsProgrammeAujourdHui === 1,
          `(${retireeDuJour.semaine.horsProgramme}/${retireeDuJour.semaine.horsProgrammeAujourdHui})`);
    check("... et son texte ne dit pas « ne compte pas » : comptee ou non a partir de demain",
          texteRetireeDuJour.includes("aujourd'hui") && texteRetireeDuJour.includes("à partir de demain, selon le programme") &&
          !texteRetireeDuJour.includes("ne compte pas"), `(${texteRetireeDuJour})`);
    check("phrases « hors programme » : aucune, une d'ailleurs, plusieurs, une d'aujourd'hui, un melange",
          phraseHorsProgramme(0, 0) === null &&
          phraseHorsProgramme(1, 0)?.includes("elle ne compte pas") === true &&
          phraseHorsProgramme(2, 0)?.includes("elles ne comptent pas") === true &&
          phraseHorsProgramme(2, 2)?.includes("2 présences annoncées pour aujourd'hui") === true &&
          phraseHorsProgramme(2, 2)?.includes("ne comptent pas") === false &&
          (() => {
            const melange = phraseHorsProgramme(3, 1) ?? "";
            return melange.includes("2 présences annoncées cette semaine") && melange.includes("1 présence annoncée pour aujourd'hui");
          })());

    const lunAnnule = { ...lun, cancelled: true, reason: "Orage" };
    const annuleePassee = vueSeule({
      lundi: LUNDI,
      jours: semaine.map((j) => (j.date === "2026-11-02" ? { ...j, occurrences: [lunAnnule] } : j)),
      presences: [presence(lun)],
      contexte: sansContexte,
      maintenant: MERCREDI_MIDI,
    });
    const lAnnulee = lignesDu(annuleePassee.semaine, "2026-11-02")[0];
    check("seance passee ANNULEE : ne compte pas, dite annulee avec la presence",
          annuleePassee.compteur.compte === 0 && lAnnulee?.genre === "annulee" && lAnnulee.annoncee);

    // M3 : un « Repos » annule n'est pas une seance annulee. Sans annonce, il ne s'affiche
    // pas (comme un Repos ordinaire) ; avec une annonce, on dit qu'elle ne compte pas.
    const reposSamAnnule = { ...reposSam, cancelled: true, reason: "Ferie" };
    const avecReposAnnule: DaySchedule[] = semaine.map((j) => (j.date === "2026-11-07" ? { ...j, occurrences: [reposSamAnnule] } : j));
    const reposAnnuleSeul = vueSeule({ lundi: LUNDI, jours: avecReposAnnule, presences: [], contexte: sansContexte, maintenant: MERCREDI_MIDI });
    check("Repos ANNULE sans annonce : aucune ligne (pas de « Annulee » au-dessus d'un jour de repos)",
          lignesDu(reposAnnuleSeul.semaine, "2026-11-07").length === 0);
    check("... et il n'est toujours pas une activite", reposAnnuleSeul.semaine.activites === activites.length);
    const reposAnnuleAnnonce = vueSeule({
      lundi: LUNDI,
      jours: avecReposAnnule,
      presences: [presence(reposSam)],
      contexte: sansContexte,
      maintenant: MERCREDI_MIDI,
    });
    const lReposAnnule = lignesDu(reposAnnuleAnnonce.semaine, "2026-11-07")[0];
    check("Repos annule ou la personne s'etait annoncee : dit annule, avec la presence, qui ne compte pas",
          lReposAnnule?.genre === "annulee" && lReposAnnule.annoncee && reposAnnuleAnnonce.compteur.compte === 0);
    check("une vraie seance annulee sans annonce : toujours dite annulee",
          lignesDu(sansAnnonce.semaine, "2026-11-05")[0]?.genre === "annulee");

    const ordinaire = vueSeule({
      lundi: LUNDI,
      jours: semaine,
      presences: [presence(lun), presence(merSoir)],
      contexte: sansContexte,
      maintenant: MERCREDI_MIDI,
    });
    const lignes = ordinaire.semaine.jours.flatMap((j) => j.lignes);
    const lunL = lignes.find((l) => l.genre === "activite" && l.o.key === lun.key);
    const merSoirL = lignes.find((l) => l.genre === "activite" && l.o.key === merSoir.key);
    check("activite commencee : ligne « activite » verrouillee (le meme composant garde son message)",
          lunL?.genre === "activite" && lunL.commencee && lunL.annoncee);
    check("activite a venir : ligne « activite » ouverte", merSoirL?.genre === "activite" && !merSoirL.commencee && merSoirL.annoncee);
    check("jours sans rien a montrer : absents de la liste", !ordinaire.semaine.jours.some((j) => j.date === "2026-11-03"));
  }

  /* ─── Description et infos privees ──────────────────────────────────────── */

  console.log("Description et infos privees");
  {
    check("texte remis d'aplomb (fins de ligne, controles, lignes vides)",
          normaliserTexte("  Bonjour\r\n\r\n\r\n\r\nJe monte\u0007 Luna  \n") === "Bonjour\n\nJe monte Luna");
    check("emojis gardes", normaliserTexte("Cavaliere 🐎✨") === "Cavaliere 🐎✨");
    check("tabulation : une espace, les mots ne se collent pas", normaliserTexte("Cavaliere\tdepuis\u000B2019") === "Cavaliere depuis 2019");
    check("description valide", validerDescription("Je suis Marie.", null).ok);
    check("identique a celle publiee : refusee", !validerDescription(" Je suis Marie. ", "Je suis Marie.").ok);
    const vide = validerDescription("   ", "Ancienne");
    check("vide : demande de retrait permise", vide.ok && vide.valeur === "");
    check("vide sans description publiee : refusee", !validerDescription("", null).ok);
    check(`plus de ${DESCRIPTION_MAX} caracteres : refusee`, !validerDescription("a".repeat(DESCRIPTION_MAX + 1), null).ok);
    check(`exactement ${DESCRIPTION_MAX} : acceptee`, validerDescription("a".repeat(DESCRIPTION_MAX), null).ok);

    check("cles des infos privees : uniques et sures",
          new Set(INFOS_PRIVEES.map((c) => c.cle)).size === INFOS_PRIVEES.length && INFOS_PRIVEES.every((c) => /^[a-z0-9-]{1,64}$/.test(c.cle)));
    const lues = lireInfosPrivees((cle) => ({ anniversaire: " 12\nmars ", note: "Bonjour", pirate: "x" } as Record<string, string>)[cle]);
    check("seules les cles connues sont lues",
          lues.ok && !lues.valeur.has("pirate") && lues.valeur.size === INFOS_PRIVEES.length);
    check("champ d'une ligne : retours a la ligne aplatis", lues.ok && lues.valeur.get("anniversaire") === "12 mars");
    check("champ absent : vide (= effacer)", lues.ok && lues.valeur.get("disponibilites") === "");
    const trop = lireInfosPrivees((cle) => (cle === "note" ? "x".repeat(5000) : ""));
    check("trop long : refuse, en nommant le champ", !trop.ok && trop.erreur.includes("Un mot pour l'encadrement"));
  }

  /* ─── Graphiques ────────────────────────────────────────────────────────── */

  console.log("Graphiques");
  {
    check("mois valide", moisDe("2026-02")?.jours.length === 28 && moisDe("2028-02")?.jours.length === 29);
    check("libelle du mois", moisDe("2026-11")?.libelle === "novembre 2026");
    check("mois impossibles refuses",
          [null, "", "2026-13", "2026-00", "2026-1", "1999-12", "2101-01", "2026-10-01", "abcd-ef"].every((v) => moisDe(v) === null));
    check("mois voisins, passage d'annee", moisDecale("2026-01", -1) === "2025-12" && moisDecale("2026-12", 1) === "2027-01");
    check("pas de voisin hors bornes", moisDecale("2100-12", 1) === null && moisDecale("2000-01", -1) === null);

    // Novembre 2026 commence un dimanche et finit un lundi : six lignes.
    const nov = moisDe("2026-11")!;
    const lundisNov = lundisDuCalendrier(nov);
    check("calendrier de novembre 2026 : six lundis, du 26 octobre au 30 novembre",
          lundisNov.length === 6 && lundisNov[0] === "2026-10-26" && lundisNov[5] === "2026-11-30", `(${lundisNov.join(", ")})`);
    // Fevrier 2027 commence un lundi et finit un dimanche : quatre lignes, pas une de plus.
    const fev = lundisDuCalendrier(moisDe("2027-02")!);
    check("fevrier 2027 : quatre lignes exactement",
          fev.length === 4 && fev[0] === "2027-02-01" && fev[3] === "2027-02-22", `(${fev.join(", ")})`);

    const oct29 = occ({ key: "slot-9-2026-10-29", date: "2026-10-29" });
    const nov10 = occ({ key: "slot-1-2026-11-10", date: "2026-11-10", startTime: "19:00" });
    // Un creneau du mardi 3, fait, puis retire du programme (passe fige : il compte encore).
    const mar3Retire = occ({ key: "slot-8-2026-11-03", date: "2026-11-03", startTime: "18:00" });
    const programmes = new Map<string, ProgrammeSemaine>(
      lundisNov.map((l) => [l, { activites: [] as Occurrence[], annulees: new Set<string>() }]),
    );
    programmes.set("2026-10-26", programmeDeLaSemaine([{ date: "2026-10-29", dayOfWeek: 4, occurrences: [oct29] }]));
    programmes.set(LUNDI, programmeDeLaSemaine(semaine));
    programmes.set("2026-11-09", programmeDeLaSemaine([{ date: "2026-11-10", dayOfWeek: 2, occurrences: [nov10] }]));
    const siennes = [
      ...[lun, merSoir, merMatin, jeuAnnulee, oct29, nov10, mar3Retire].map(presence),
      // Une activite a venir sortie du programme : ne compte pas, nulle part.
      { occurrenceKey: "extra-404", date: "2026-11-06" },
    ];
    const cal = calendrier(nov, programmes, siennes, MERCREDI_MIDI);
    const cases = cal.flat();
    const caseDu = (d: string) => cases.find((c) => c.date === d)!;
    check("semaines du lundi au dimanche",
          cal.length === 6 && cal.every((s) => s.length === 7) && cal[0][0].date === "2026-10-26" && cal[5][6].date === "2026-12-06");
    check("le jour du mois voisin ne porte rien, meme annonce",
          !caseDu("2026-10-29").dansLeMois && caseDu("2026-10-29").activites.length === 0);
    check("lundi : une activite, passee", caseDu("2026-11-02").activites.length === 1 && caseDu("2026-11-02").aVenir === 0);
    const mer = caseDu("2026-11-04");
    check("mercredi : deux activites dans l'ordre de l'heure, dont une a venir",
          mer.activites.map((o) => o.key).join() === `${merMatin.key},${merSoir.key}` && mer.aVenir === 1);
    check("seance annulee : ne compte pas dans le calendrier", caseDu("2026-11-05").activites.length === 0);
    check("le 10 : a venir", caseDu("2026-11-10").activites.length === 1 && caseDu("2026-11-10").aVenir === 1);
    check("aujourd'hui marque, et lui seul", cases.filter((c) => c.estAujourdHui).map((c) => c.date).join() === "2026-11-04");
    check("passe fige : le creneau retire du mardi 3 compte, sans titre a montrer",
          caseDu("2026-11-03").activites.length === 0 && caseDu("2026-11-03").retirees === 1);
    check("activite a venir hors programme : rien le vendredi 6", caseDu("2026-11-06").retirees === 0 && caseDu("2026-11-06").activites.length === 0);

    // #22 : un jour mixte (une activite faite, une a venir) n'est pas « tout a venir ».
    const formeDu = (d: string) => formeDuJour(caseDu(d));
    check("jour mixte : « mixte », 1 faite et 1 a venir",
          formeDu("2026-11-04").forme === "mixte" && formeDu("2026-11-04").faites === 1 && formeDu("2026-11-04").aVenir === 1,
          `(${JSON.stringify(formeDu("2026-11-04"))})`);
    check("jour passe : « faite »", formeDu("2026-11-02").forme === "faite" && formeDu("2026-11-02").faites === 1);
    check("jour d'une activite retiree depuis : « faite »", formeDu("2026-11-03").forme === "faite" && formeDu("2026-11-03").faites === 1);
    check("jour a venir : « a-venir »", formeDu("2026-11-10").forme === "a-venir" && formeDu("2026-11-10").faites === 0);
    check("jour sans presence : « vide »", formeDu("2026-11-12").forme === "vide");
    const aVingtDeuxHeures = calendrier(nov, programmes, siennes, { date: "2026-11-04", heure: "22:00" });
    check("le meme jour, une fois tout commence : « faite »",
          formeDuJour(aVingtDeuxHeures.flat().find((c) => c.date === "2026-11-04")!).forme === "faite");

    // #8 / #20 : les barres prennent le verdict de l'admin (`suiviDesSemaines`).
    const lundis = semainesGlissantes("2026-11-04", 4);
    const deux = (lundi: string): ProgrammeSemaine => ({
      activites: [occ({ key: `slot-1-${lundi}`, date: lundi }), occ({ key: `slot-2-${lundi}`, date: lundi, startTime: "21:00" })],
      annulees: new Set(),
    });
    const programmesBarres = new Map<string, ProgrammeSemaine>([
      ["2026-10-12", deux("2026-10-12")],
      ["2026-10-19", deux("2026-10-19")],
      ["2026-10-26", programmes.get("2026-10-26")!],
      [LUNDI, programmes.get(LUNDI)!],
    ]);
    const presencesBarres = [{ occurrenceKey: "slot-1-2026-10-19", date: "2026-10-19" }, ...siennes];
    const barresDe = (contexte: { arriveeLe: string | null; excusees: Set<string> }) =>
      barresParSemaine(
        suiviDesSemaines({ lundis, aujourdHui: "2026-11-04", ...contexte, programmes: programmesBarres, presences: presencesBarres }).cases,
        "2026-11-04",
      );

    const barres = barresDe({ arriveeLe: "2026-10-14", excusees: new Set() });
    check("quatre barres, la plus ancienne d'abord", barres.map((b) => b.lundi).join() === "2026-10-12,2026-10-19,2026-10-26,2026-11-02");
    check("comptes par semaine (passe fige compris), annulee et hors programme exclues",
          barres.map((b) => b.compte).join() === "0,1,1,4", `(${barres.map((b) => b.compte).join()})`);
    check("statuts de l'admin : arrivee, jugee, moins de 2 activites, en cours",
          barres.map((b) => b.statut).join() === "arrivee,jugee,sans-activite,en-cours", `(${barres.map((b) => b.statut).join()})`);
    check("etats : non exigee, manque (✗), non exigee, atteint",
          barres.map((b) => b.etat).join() === "non-exigee,manque,non-exigee,atteint", `(${barres.map((b) => b.etat).join()})`);
    check("une semaine non exigee porte le mot de l'admin, jamais « en dessous du minimum »",
          barres[0].mot === motDuStatut("arrivee") && barres[2].mot === motDuStatut("sans-activite") && barres[1].mot === null);
    check("reperes sous la date : arrivee, rien, non exigee, en cours",
          barres.map((b) => b.repere ?? "").join() === "arrivée,,non exigée,en cours", `(${barres.map((b) => b.repere).join()})`);
    check("seule la semaine courante est « en cours »", barres.map((b) => b.enCours).join() === "false,false,false,true");
    const bilan = bilanDesBarres(barres);
    check("bilan : atteint 1 semaine sur 2 exigees, 2 non exigees hors du total",
          bilan.atteintes === 1 && bilan.exigees === 2 && bilan.nonExigees === 2, `(${JSON.stringify(bilan)})`);
    check("libelles : court sous la barre, semaine entiere pour la bulle",
          barres[3].court === "2 nov." && barres[3].libelle === "du 2 au 8 novembre 2026", `(${barres[3].court} / ${barres[3].libelle})`);

    const excusees = barresDe({ arriveeLe: "2026-10-01", excusees: new Set(["2026-10-19"]) });
    check("semaine excusee : neutre, « excusee », avec le mot de l'admin",
          excusees[1].statut === "excusee" && excusees[1].etat === "non-exigee" && excusees[1].repere === "excusée" &&
          excusees[1].mot === motDuStatut("excusee"));
    check("sans l'arrivee : la semaine du 12 octobre est jugee, et manquee",
          excusees[0].statut === "jugee" && excusees[0].etat === "manque");

    // Le scenario de la revue : une recrue arrivee cette semaine, juste apres la remise a zero.
    const douze = semainesGlissantes("2026-11-04", 12);
    const recrue = barresParSemaine(
      suiviDesSemaines({
        lundis: douze,
        aujourdHui: "2026-11-04",
        arriveeLe: "2026-11-02",
        excusees: new Set(),
        programmes: new Map(douze.map((l) => [l, deux(l)])),
        presences: [],
      }).cases,
      "2026-11-04",
    );
    const bilanRecrue = bilanDesBarres(recrue);
    check("recrue arrivee cette semaine : aucune barre en manque, 0 semaine exigee sur 12",
          !recrue.some((b) => b.etat === "manque") && bilanRecrue.exigees === 0 && bilanRecrue.nonExigees === 12 &&
          recrue.slice(0, 11).every((b) => b.statut === "avant" && b.repere === "avant") && recrue[11].statut === "arrivee",
          `(${JSON.stringify(bilanRecrue)})`);

    const semaineDuCal = cal[1].reduce((s, c) => s + c.activites.length + c.retirees, 0);
    check("meme regle : la barre d'une semaine = ses cases du calendrier",
          semaineDuCal === barres[3].compte, `(${semaineDuCal} / ${barres[3].compte})`);
    check("echelle : toujours au-dessus du minimum",
          hautDeLEchelle(barres) === 4 && hautDeLEchelle([{ compte: 0 }]) === 3 && hautDeLEchelle([{ compte: 5 }]) === 5 && hautDeLEchelle([]) === 3);

    // M5 : le resume du calendrier s'accorde au singulier.
    check("resume du mois : aucune, une a venir (singulier), toutes a venir, melange, aucune a venir",
          resumeDuMois(0, 0, "novembre 2026") === "Aucune présence en novembre 2026." &&
          resumeDuMois(1, 1, "novembre 2026") === "1 présence en novembre 2026, à venir." &&
          resumeDuMois(2, 2, "novembre 2026") === "2 présences en novembre 2026, toutes à venir." &&
          resumeDuMois(3, 1, "novembre 2026") === "3 présences en novembre 2026, dont 1 à venir." &&
          resumeDuMois(1, 0, "novembre 2026") === "1 présence en novembre 2026.",
          `(${resumeDuMois(1, 1, "novembre 2026")})`);

    // M4 : sur telephone, une DATE sur deux est masquee, jamais le repere (« arrivee »,
    // « excusee »…) d'une semaine non exigee.
    const douzeSemaines = semainesGlissantes("2026-11-04", 12);
    const recrueBarres = barresParSemaine(
      suiviDesSemaines({
        lundis: douzeSemaines,
        aujourdHui: "2026-11-04",
        arriveeLe: "2026-11-02",
        excusees: new Set(),
        programmes: new Map(douzeSemaines.map((l) => [l, deux(l)])),
        presences: [],
      }).cases,
      "2026-11-04",
    );
    const html = renderToStaticMarkup(createElement(GraphiqueSemaines, { barres: recrueBarres }));
    const masques = [...html.matchAll(/<span class="[^"]*\binvisible\b[^"]*">([^<]*)<\/span>/g)].map((m) => m[1]);
    check("12 semaines : six dates masquees sur telephone (une sur deux), toutes des dates",
          masques.length === 6 && masques.every((t) => recrueBarres.some((b) => b.court === t)), `(${masques.join(" | ")})`);
    check("les reperes ne sont jamais masques : aucun ne figure dans un element « invisible »",
          !masques.some((t) => t === "avant" || t === "arrivée") &&
          (html.match(/>avant</g) ?? []).length === 11 && html.includes(">arrivée<"));
    // Vu au navigateur a 375 px : la page debordait (782 px) a cause de ces deux details.
    check("telephone : colonne du graphique en minmax(0,1fr) (douze dates « nowrap » l'elargissaient au-dela du panneau)",
          html.includes("grid-cols-[2.25rem_minmax(0,1fr)]") && !html.includes("grid-cols-[2.25rem_1fr]"));
    check("telephone : le tableau pour lecteurs d'ecran est DANS un conteneur sr-only (sr-only sur un <table> debordait de 300 px)",
          html.includes('<div class="sr-only"><table>') && !html.includes('<table class="sr-only"'));
    check("seules les six dates portent « invisible » : pas la colonne entiere, qui emporterait son repere",
          (html.match(/\binvisible\b/g) ?? []).length === 6 && !/<span[^>]*invisible[^>]*>[^<]*<(?!\/span)/.test(html));
  }

  /* ─── Robustesse ────────────────────────────────────────────────────────── */

  console.log("Robustesse");
  {
    const table = { annule: "Connexion annulee.", introuvable: "Introuvable." };
    check("code connu : son message", messageDe(table, "annule") === "Connexion annulee.");
    check("codes herites d'Object : aucun message (la page plantait)",
          ["constructor", "toString", "__proto__", "valueOf", "hasOwnProperty"].every((c) => messageDe(table, c) === null));
    check("code absent ou vide : aucun message", messageDe(table, undefined) === null && messageDe(table, "") === null);

    check("description : U+0085 / U+2028 deviennent de vrais retours, les C1 disparaissent",
          normaliserTexte("Un\u0085Deux\u2028Trois\u009Bquatre") === "Un\nDeux\nTroisquatre");

    let appels = 0;
    const interblocage = Object.assign(new Error("Deadlock found"), { errno: 1213, code: "ER_LOCK_DEADLOCK" });
    const enveloppee = Object.assign(new Error("Failed query"), { cause: interblocage });
    check("interblocage reconnu, directement ou en cause d'une erreur Drizzle",
          estInterblocage(interblocage) && estInterblocage(enveloppee) && !estInterblocage(new Error("autre")) && !estInterblocage(null));
    const rejouee = await avecReprise(async () => {
      appels++;
      if (appels < 3) throw enveloppee;
      return "ecrit";
    });
    check("victime d'un interblocage : rejouee jusqu'a reussir (3 essais)", rejouee === "ecrit" && appels === 3);
    appels = 0;
    let leve: unknown = null;
    try {
      await avecReprise(async () => {
        appels++;
        throw enveloppee;
      });
    } catch (e) {
      leve = e;
    }
    check("au-dela de trois essais : l'erreur remonte", leve === enveloppee && appels === 3);
    appels = 0;
    leve = null;
    const doublon = Object.assign(new Error("Duplicate"), { errno: 1062 });
    try {
      await avecReprise(async () => {
        appels++;
        throw doublon;
      });
    } catch (e) {
      leve = e;
    }
    check("une autre erreur n'est jamais rejouee", leve === doublon && appels === 1);
  }
}

main().then(() => {
  console.log("");
  console.log(ko === 0 ? "=> TOUT PASSE" : `=> ${ko} ECHEC(S)`);
  process.exit(ko === 0 ? 0 : 1);
});
