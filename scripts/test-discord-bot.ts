import { generateKeyPairSync, sign as signer } from "node:crypto";
import { lireJour, traiter, type Config, type Depot } from "@/lib/discord/bot-presences";
import {
  EPHEMERE,
  Interaction,
  MAX_CONTENU,
  MAX_CUSTOM_ID,
  MAX_OPTIONS_MENU,
  Reponse,
  aUnRole,
  contenuBorne,
  echapperMarkdown,
  listeBornee,
  listeRoles,
  type InteractionRecue,
  type ReponseInteraction,
} from "@/lib/discord/protocole";
import { signatureValide } from "@/lib/discord/verify";
import { addDays, isoDayOfWeek, weekDates } from "@/lib/dates";
import { SEMAINES_FUTURES_MAX, SEMAINES_PASSEES_MAX, type Presence } from "@/lib/presences/core";
import type { DaySchedule, Occurrence } from "@/lib/schedule/core";

/**
 * Tests du bot des présences. `npm run test:discord`.
 *
 * Ni Discord ni MySQL : le dépôt est un tableau en mémoire, l'emploi du temps une
 * liste d'occurrences, et les interactions sont fabriquées à la main. C'est ce qui
 * permet de vérifier les REFUS de permission, qu'on ne peut pas éprouver à la main
 * sans se créer trois comptes — et l'heure, qu'on ne peut pas attendre.
 *
 * Le parcours testé est celui du PANNEAU : un message public posté par
 * l'encadrement, où les membres cliquent sans jamais taper de commande.
 */

let ko = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "OK   " : "ECHEC"}  ${label}${detail ? "  " + detail : ""}`);
  if (!ok) ko++;
};

const ROLE_JOUEUR = "1500000000000000010";
const ROLE_MODO = "1500000000000000011";
const ROLE_INTRUS = "1111111111111111111";
const MOI = "123456789012345678";
const AUTRE = "999999999999999999";
const TROISIEME = "888888888888888888";

const SALON = "1500000000000000001";
const AUTRE_SALON = "1500000000000000002";

// Mercredi 4 novembre 2026, 15 h à Paris. Semaine du lundi 2 au dimanche 8.
const LUNDI = "2026-11-02";
const MAINTENANT = { date: "2026-11-04", heure: "15:00" };

const CFG: Config = {
  rolesDeclarer: [ROLE_JOUEUR],
  rolesLister: [ROLE_MODO],
  rolesPanneau: [ROLE_MODO],
  salonAutorise: null,
  maintenant: MAINTENANT,
};
const CFG_SALON: Config = { ...CFG, salonAutorise: SALON };

/* ─── Programme et dépôt en mémoire ───────────────────────────────────────── */

function occ(p: Partial<Occurrence> & { key: string; date: string }): Occurrence {
  return {
    kind: "slot",
    slotId: 1,
    overrideId: null,
    eventSlug: null,
    startTime: "21:00",
    endTime: "22:00",
    title: "Dressage",
    description: null,
    category: "dressage",
    cancelled: false,
    reason: null,
    modified: false,
    ...p,
  };
}

const LUN = occ({ key: "slot-1-2026-11-02", date: "2026-11-02", startTime: "20:00" }); // commencée
const MER_MATIN = occ({ key: "slot-2-2026-11-04", date: "2026-11-04", startTime: "10:00", title: "Saut", category: "saut" }); // commencée
const MER_SOIR = occ({ key: "extra-7", date: "2026-11-04", startTime: "21:00", title: "Balade", category: "balade", kind: "extra", slotId: null, overrideId: 7 });
const JEU_ANNULEE = occ({ key: "slot-3-2026-11-05", date: "2026-11-05", cancelled: true, reason: "Maintenance" });
const SAM = occ({ key: "slot-1-2026-11-07", date: "2026-11-07" });
const DIM = occ({ key: "event-4", date: "2026-11-08", startTime: "18:00", title: "Gala", category: "evenement", kind: "event", slotId: null, eventSlug: "gala" });
const LUN_SUIVANT = occ({ key: "slot-1-2026-11-09", date: "2026-11-09", startTime: "20:00" });

const PROGRAMME = [LUN, MER_MATIN, MER_SOIR, JEU_ANNULEE, SAM, DIM, LUN_SUIVANT];

/** Ce que la fiche ACTIVE d'un compte apporte au jugement : son arrivée, ses semaines excusées. */
type ContexteDeTest = { arriveeLe: string | null; excusees: string[] };

/**
 * MOI porte une fiche ACTIVE sans arrivée ni excuse, sauf indication contraire dans
 * `contextes` : la plupart des parcours testés sont ceux d'une membre. Tout autre
 * compte n'en a pas — comme en production, où `contexteDuCompte` ne voit que les
 * fiches actives. `null` retire sa fiche à MOI : fiche partie, désactivée ou jamais
 * reliée, pour l'admin comme pour le bot, la même chose.
 */
const FICHE_SIMPLE: ContexteDeTest = { arriveeLe: null, excusees: [] };

function depotDeTest(
  programme: Occurrence[] = PROGRAMME,
  initiales: Omit<Presence, "id">[] = [],
  fiches: Record<string, string> = {},
  contextes: Record<string, ContexteDeTest | null> = {},
) {
  let suite = 0;
  const presences: Presence[] = initiales.map((p) => ({ ...p, id: ++suite }));
  const ecritures: { ajouter: string[]; retirer: string[] }[] = [];
  const semainesLues: string[] = [];
  const contextesLus: { compte: string; debut: string; fin: string }[] = [];
  const tousLus: { debut: string; fin: string }[] = [];
  const contextesEnVigueur: Record<string, ContexteDeTest | null> = { [MOI]: FICHE_SIMPLE, ...contextes };
  const depot: Depot = {
    async semaine(lundi) {
      semainesLues.push(lundi);
      return weekDates(lundi).map(
        (date): DaySchedule => ({
          date,
          dayOfWeek: isoDayOfWeek(date),
          occurrences: programme.filter((o) => o.date === date),
        }),
      );
    },
    async presencesDe(id, debut, fin) {
      return presences.filter((p) => p.discordUserId === id && p.date >= debut && p.date <= fin);
    },
    async presencesDeTous(debut, fin) {
      tousLus.push({ debut, fin });
      return presences.filter((p) => p.date >= debut && p.date <= fin);
    },
    async appliquerChangements(qui, ajouter, retirer) {
      ecritures.push({ ajouter: ajouter.map((a) => a.key), retirer: [...retirer] });
      for (const cle of retirer) {
        const k = presences.findIndex((p) => p.discordUserId === qui.discordUserId && p.occurrenceKey === cle);
        if (k >= 0) presences.splice(k, 1);
      }
      for (const a of ajouter) {
        if (presences.some((p) => p.discordUserId === qui.discordUserId && p.occurrenceKey === a.key)) continue;
        presences.push({ id: ++suite, discordUserId: qui.discordUserId, discordUsername: qui.discordUsername, occurrenceKey: a.key, date: a.date });
      }
    },
    async presencesPour(cle) {
      return presences.filter((p) => p.occurrenceKey === cle);
    },
    async nomsDesFiches() {
      return new Map(Object.entries(fiches));
    },
    // Sans fiche active : ni arrivée ni excuse, et `ficheActive` faux, comme `contexteDuCompte`.
    async contexteDuCompte(compte, debut, fin) {
      contextesLus.push({ compte, debut, fin });
      const c = contextesEnVigueur[compte];
      if (!c) return { ficheActive: false, arriveeLe: null, excusees: new Set() };
      return {
        ficheActive: true,
        arriveeLe: c.arriveeLe,
        excusees: new Set(c.excusees.filter((l) => l >= debut && l <= fin)),
      };
    },
  };
  return { depot, presences, ecritures, semainesLues, contextesLus, tousLus };
}

/** Ce qu'un clic sur le site écrit, sans passer par le bot. */
const surLeSite = {
  annoncer(presences: Presence[], o: Occurrence, id = MOI) {
    presences.push({ id: 1000 + presences.length, discordUserId: id, discordUsername: "Katarina", occurrenceKey: o.key, date: o.date });
  },
  retirer(presences: Presence[], o: Occurrence, id = MOI) {
    const k = presences.findIndex((p) => p.discordUserId === id && p.occurrenceKey === o.key);
    if (k >= 0) presences.splice(k, 1);
  },
};

const pres = (o: Occurrence, id = MOI, pseudo = "Katarina"): Omit<Presence, "id"> => ({
  discordUserId: id,
  discordUsername: pseudo,
  occurrenceKey: o.key,
  date: o.date,
});

/* ─── Fabriques d'interactions ────────────────────────────────────────────── */

const membre = (roles: string[], id = MOI) => ({
  user: { id, username: "katarina" },
  nick: "Katarina",
  roles,
});

const commande = (
  name: string,
  roles: string[],
  options?: { name: string; type: number; value: string }[],
  salon = SALON,
): InteractionRecue => ({
  id: "1", type: Interaction.COMMANDE, token: "t", guild_id: "g", channel_id: salon,
  member: membre(roles), data: { name, ...(options ? { options } : {}) },
});

const composant = (
  customId: string,
  roles: string[],
  values?: string[],
  origine?: InteractionRecue["message"],
  userId = MOI,
): InteractionRecue => ({
  id: "1", type: Interaction.COMPOSANT, token: "t", guild_id: "g", channel_id: SALON,
  member: membre(roles, userId),
  ...(origine ? { message: origine } : {}),
  data: { custom_id: customId, ...(values ? { values } : {}) },
});

type Donnees = { data?: Record<string, unknown> };
type Rangee = {
  components: {
    type?: number;
    options?: { label: string; value: string; description?: string; default?: boolean }[];
    custom_id?: string;
    label?: string;
    disabled?: boolean;
    min_values?: number;
    max_values?: number;
  }[];
};

const texte = (r: Donnees) => String(r.data?.content ?? "");
const composants = (r: Donnees) => (r.data?.components ?? []) as Rangee[];
const estEphemere = (r: Donnees) => r.data?.flags === EPHEMERE;
const menuDe = (r: Donnees) => composants(r).flatMap((x) => x.components).find((c) => c.type === 3);
const boutons = (r: Donnees) => composants(r).flatMap((x) => x.components).filter((c) => c.type === 2);
/** Le message tel que Discord le renvoie avec le clic suivant : ses composants. */
const origine = (r: Donnees): InteractionRecue["message"] => ({ id: "m1", components: composants(r) });

/** Toutes les limites de Discord qu'un message de ce bot pourrait franchir. */
function respecteLesLimites(r: ReponseInteraction): boolean {
  const ids = composants(r).flatMap((x) => x.components).map((c) => c.custom_id ?? "");
  const menu = menuDe(r);
  return (
    texte(r).length <= MAX_CONTENU &&
    composants(r).length <= 5 &&
    ids.every((id) => id.length > 0 && id.length <= MAX_CUSTOM_ID) &&
    new Set(ids).size === ids.length &&
    (!menu ||
      ((menu.options ?? []).length >= 1 &&
        (menu.options ?? []).length <= MAX_OPTIONS_MENU &&
        (menu.max_values ?? 1) <= (menu.options ?? []).length &&
        (menu.options ?? []).every((o) => o.label.length <= 100 && o.value.length <= 100)))
  );
}

/* ─── Signature ───────────────────────────────────────────────────────────── */

console.log("SIGNATURE ED25519");
{
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  // Les 32 derniers octets du SPKI sont la cle brute, telle que Discord la publie.
  const hex = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");

  const corps = JSON.stringify({ type: 1 });
  const horodatage = "1789000000";
  const sig = signer(null, Buffer.from(horodatage + corps), privateKey).toString("hex");

  check("signature authentique acceptee", signatureValide(corps, sig, horodatage, hex));
  check("corps modifie rejete", !signatureValide(corps + " ", sig, horodatage, hex));
  check("horodatage modifie rejete", !signatureValide(corps, sig, "1789000001", hex));
  check("signature tronquee rejetee", !signatureValide(corps, sig.slice(0, 100), horodatage, hex));
  check("signature vide rejetee", !signatureValide(corps, null, horodatage, hex));
  check("horodatage absent rejete", !signatureValide(corps, sig, null, hex));
  check("cle publique vide rejetee", !signatureValide(corps, sig, horodatage, ""));
  check("cle publique erronee rejetee", !signatureValide(corps, sig, horodatage, "00".repeat(32)));
  check("cle publique de mauvaise taille rejetee", !signatureValide(corps, sig, horodatage, "ab".repeat(10)));
  check("signature non hexadecimale rejetee", !signatureValide(corps, "z".repeat(128), horodatage, hex));

  const autre = generateKeyPairSync("ed25519");
  const sigAutre = signer(null, Buffer.from(horodatage + corps), autre.privateKey).toString("hex");
  check("signature d'une autre cle rejetee", !signatureValide(corps, sigAutre, horodatage, hex));
}

console.log("\nLECTURE DES ROLES");
check("role present reconnu", aUnRole(membre([ROLE_JOUEUR]), [ROLE_JOUEUR]));
check("role absent refuse", !aUnRole(membre([ROLE_INTRUS]), [ROLE_JOUEUR]));
check("aucun role configure refuse tout", !aUnRole(membre([ROLE_JOUEUR]), []));
check("membre sans role refuse", !aUnRole(membre([]), [ROLE_JOUEUR]));
check("liste lue depuis l'environnement", listeRoles(` ${ROLE_JOUEUR} , ${ROLE_MODO} `).length === 2);
check("entree invalide ignoree", listeRoles(`${ROLE_JOUEUR},bidon,42`).length === 1);
check("liste vide toleree", listeRoles(undefined).length === 0);

console.log("\nLIRE UN JOUR (/presents)");
{
  const auj = "2026-10-30";
  const lu = (s: string) => {
    const r = lireJour(s, auj);
    return r.ok ? r.valeur : `ERREUR ${r.erreur}`;
  };
  check("12/10/2026", lu("12/10/2026") === "2026-10-12");
  check("12/10/26", lu("12/10/26") === "2026-10-12");
  check("2026-10-12", lu("2026-10-12") === "2026-10-12");
  check("aujourd'hui, demain, hier", lu("aujourd'hui") === auj && lu("Demain") === "2026-10-31" && lu("hier") === "2026-10-29");
  check("l'apostrophe typographique aussi", lu("aujourd’hui") === auj);
  // Sans annee : l'annee la plus proche — on consulte aussi bien hier que demain.
  check("sans annee, deux jours avant : cette annee", lu("28/10") === "2026-10-28", lu("28/10"));
  check("sans annee, debut janvier : l'an prochain", lu("05/01") === "2027-01-05", lu("05/01"));
  check("sans annee, fin decembre de l'an passe, vu de janvier",
        (() => { const r = lireJour("28/12", "2027-01-03"); return r.ok && r.valeur === "2026-12-28"; })());
  check("29/02 sans annee, loin d'une annee bissextile : on demande l'annee", lu("29/02").includes("précise l'année"), lu("29/02"));
  check("29/02 sans annee, pres d'une annee bissextile : celle-ci",
        (() => { const r = lireJour("29/02", "2027-12-01"); return r.ok && r.valeur === "2028-02-29"; })());
  check("29/02/2028 avec son annee", lu("29/02/2028") === "2028-02-29");
  check("31/02 refuse", lu("31/02").startsWith("ERREUR") && lu("31/02").includes("n'existe pas"));
  check("2026-13-45 refuse", lu("2026-13-45").startsWith("ERREUR"));
  check("n'importe quoi refuse", lu("vendredi prochain").includes("n'est pas une date"));
  check("vide refuse", lu("   ").includes("manquant"));
  check("une saisie demesuree est bornee dans le message", lu("x".repeat(500)).length < 120);
}

/* ─── Parcours ────────────────────────────────────────────────────────────── */

async function main() {
  console.log("\nLE PANNEAU");
  {
    const { depot } = depotDeTest();

    const r1 = await traiter(commande("panneau-presences", [ROLE_MODO]), depot, CFG);
    check("l'encadrement peut publier le panneau", texte(r1).includes("Présences — Queen Pearls"));
    check("l'ancien nom a disparu du panneau", !/great ladies|legacy/i.test(texte(r1)));
    check("le panneau est PUBLIC, pas ephemere", !estEphemere(r1));
    const b = boutons(r1);
    check("un seul bouton sur le panneau", b.length === 1);
    check("c'est « Mes présences »", b[0]?.custom_id === "pres:p:miennes" && b[0]?.label === "Mes présences");
    check("le panneau dit le minimum de 2 par semaine", texte(r1).includes("au moins 2 par semaine"));
    check("et qu'une activite commencee ne se change plus", texte(r1).includes("commencée ne se change plus"));
    check("aucune mention ne notifie depuis le panneau",
          JSON.stringify(r1.data?.allowed_mentions) === JSON.stringify({ parse: [] }));

    const r2 = await traiter(commande("panneau-presences", [ROLE_JOUEUR]), depot, CFG);
    check("un membre ordinaire ne peut pas le publier", texte(r2).includes("Seul l'encadrement"));
    check("et ce refus, lui, est ephemere", estEphemere(r2));

    const r3 = await traiter(commande("panneau-presences", [ROLE_MODO]), depot, { ...CFG, rolesPanneau: [] });
    check("sans role de panneau configure, l'encadrement peut", !estEphemere(r3));
  }

  console.log("\nPERMISSIONS ET COMMANDES");
  {
    const { depot, ecritures } = depotDeTest();

    const r1 = await traiter(commande("presents", [ROLE_JOUEUR]), depot, CFG);
    check("/presents sans le role est refuse", texte(r1).includes("réservée à l'encadrement"));
    check("le refus est ephemere", estEphemere(r1));

    const r2 = await traiter(commande("presents", [ROLE_MODO]), depot, CFG);
    check("/presents avec le role est accepte", texte(r2).includes("Présences annoncées"));

    const prive: InteractionRecue = {
      id: "1", type: Interaction.COMMANDE, token: "t",
      user: { id: MOI, username: "katarina" }, data: { name: "presences" },
    };
    const r3 = await traiter(prive, depot, CFG);
    check("hors serveur, tout est refuse", texte(r3).includes("serveur de Queen Pearls"));

    const r4 = await traiter(commande("inconnue", [ROLE_JOUEUR]), depot, CFG);
    check("commande inconnue geree", texte(r4).includes("inconnue"));

    const r5 = await traiter(commande("presences", [ROLE_JOUEUR]), depot, CFG);
    check("/presences ouvre la semaine", texte(r5).includes("Semaine du 2 au 8 novembre 2026"));
    check("dans un message NEUF (une commande n'a pas de message a remplacer)", r5.type === Reponse.MESSAGE);
    check("ephemere", estEphemere(r5));

    const sansAuteur: InteractionRecue = { id: "1", type: Interaction.COMMANDE, token: "t", data: { name: "presences" } };
    check("sans auteur identifiable, refus clair", texte(await traiter(sansAuteur, depot, CFG)).includes("identifier"));
    check("aucune ecriture dans tout ce bloc", ecritures.length === 0);
  }

  console.log("\nLES ANCIENS BOUTONS ET COMMANDES");
  {
    const { depot, ecritures } = depotDeTest();
    const ANCIEN = "Le club annonce maintenant ses présences : utilise le bouton « Mes présences » du nouveau panneau";

    for (const id of ["abs:p:declarer", "abs:p:miennes", "abs:choisir", "abs:quand:vacances:demain", "abs:del:3"]) {
      const r = await traiter(composant(id, [ROLE_JOUEUR], ["1"]), depot, CFG);
      check(`${id} renvoie au nouveau panneau`, texte(r).includes(ANCIEN));
      // Le panneau d'avant est PUBLIC : une mise a jour le modifierait pour tout le salon.
      check(`${id} repond par un message NEUF, jamais en modifiant le panneau`, r.type === Reponse.MESSAGE && estEphemere(r));
    }
    for (const nom of ["absences", "panneau-absences"]) {
      const r = await traiter(commande(nom, [ROLE_MODO]), depot, CFG);
      check(`/${nom} renvoie au nouveau panneau`, texte(r).includes(ANCIEN) && estEphemere(r));
    }
    const autreSalon = await traiter(commande("absences", [ROLE_MODO], undefined, AUTRE_SALON), depot, CFG_SALON);
    check("meme hors du salon, l'ancienne commande dit par quoi elle est remplacee",
          texte(autreSalon).includes(ANCIEN) && texte(autreSalon).includes(`<#${SALON}>`));

    const modale: InteractionRecue = {
      id: "1", type: Interaction.MODALE_SOUMISE, token: "t", guild_id: "g", channel_id: SALON,
      member: membre([ROLE_JOUEUR]), message: { id: "m1" }, data: { custom_id: "abs:new:vacances" },
    };
    const r6 = await traiter(modale, depot, CFG);
    check("un ancien formulaire soumis renvoie au nouveau panneau", texte(r6).includes(ANCIEN) && r6.type === Reponse.MESSAGE);
    const r7 = await traiter({ ...modale, data: { custom_id: "inconnu" } }, depot, CFG);
    check("un formulaire inconnu le dit", texte(r7).includes("Formulaire inconnu"));
    check("rien n'est ecrit par une ancienne interaction", ecritures.length === 0);
  }

  console.log("\nMES PRESENCES : LA SEMAINE");
  {
    const { depot } = depotDeTest(PROGRAMME, [pres(LUN), pres(JEU_ANNULEE), pres(DIM, AUTRE, "Lyra")]);

    const r = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, CFG);
    const t = texte(r);
    check("depuis le panneau public : un message NEUF", r.type === Reponse.MESSAGE);
    check("ephemere", estEphemere(r));
    check("le compteur de la semaine", t.includes("**Semaine du 2 au 8 novembre 2026 — 1/2**"), t.split("\n")[0]);
    check("son etat en mots", t.includes("Encore 1 activité à choisir."));
    check("l'activite annoncee et commencee : ✅ et 🔒", t.includes("✅ Lun 2 nov. · 20h – 22h · Dressage 🔒"));
    check("l'activite commencee non annoncee : ▫️ et 🔒", t.includes("▫️ Mer 4 nov. · 10h – 22h · Saut 🔒"));
    check("une activite a venir : ▫️ sans verrou", t.includes("▫️ Mer 4 nov. · 21h – 22h · Balade\n"));
    check("la seance annulee ou j'etais annoncee : signalee, ne compte plus",
          t.includes("🚫 ~~Jeu 5 nov.") && t.includes("annulée, ne compte plus"));
    check("une legende donne le sens des signes", t.includes("✅ tu viens") && t.includes("🔒 commencée"));
    check("les presences des autres n'apparaissent pas", !t.includes("Lyra"));
    check("l'activite de la semaine suivante n'y est pas", !t.includes("9 nov."));

    const m = menuDe(r);
    const valeurs = (m?.options ?? []).map((o) => o.value);
    check("le menu ne propose que les activites PAS encore commencees",
          JSON.stringify(valeurs) === JSON.stringify([MER_SOIR.key, SAM.key, DIM.key]), valeurs.join(", "));
    check("la seance annulee n'est pas proposee", !valeurs.includes(JEU_ANNULEE.key));
    check("choix multiples, de 0 a toutes", m?.min_values === 0 && m?.max_values === 3);
    check("le menu vise la semaine", m?.custom_id === `pres:choix:${LUNDI}`);
    check("rien n'est pre-coche quand je ne suis annoncee a rien de modifiable",
          (m?.options ?? []).every((o) => !o.default));
    check("la categorie sert de description", (m?.options ?? [])[0]?.description === "Balade");

    const nav = boutons(r);
    check("boutons precedente / suivante", nav.some((b) => b.custom_id === "pres:sem:2026-10-26:p") && nav.some((b) => b.custom_id === "pres:sem:2026-11-09:s"));
    check("pas de « Cette semaine » quand on y est deja", !nav.some((b) => b.label === "Cette semaine"));
    check("toutes les limites de Discord respectees", respecteLesLimites(r));

    // Deja annoncee a une activite modifiable : elle est pre-cochee.
    const { depot: d2 } = depotDeTest(PROGRAMME, [pres(SAM)]);
    const r2 = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), d2, CFG);
    const coches = (menuDe(r2)?.options ?? []).filter((o) => o.default).map((o) => o.value);
    check("les activites deja annoncees sont pre-cochees", JSON.stringify(coches) === JSON.stringify([SAM.key]));
  }

  console.log("\nMES PRESENCES : LE CHOIX DANS LE MENU");
  {
    const { depot, presences, ecritures } = depotDeTest(PROGRAMME, [pres(LUN)]);

    const vue = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, CFG);
    const r1 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [MER_SOIR.key, SAM.key], origine(vue)), depot, CFG);
    check("deux activites ajoutees", presences.filter((p) => p.discordUserId === MOI).length === 3);
    check("avec le jour de l'activite", presences.some((p) => p.occurrenceKey === SAM.key && p.date === SAM.date));
    check("sous le pseudo de serveur", presences.every((p) => p.discordUsername === "Katarina"));
    check("le message se met a jour en place", r1.type === Reponse.MISE_A_JOUR_MESSAGE);
    check("le compteur suit : 3/2", texte(r1).includes("— 3/2**"), texte(r1).split("\n").find((l) => l.includes("Semaine")) ?? "");
    check("l'obligation est remplie, en mots, avec sa coche", texte(r1).includes("✔️ Obligation remplie"));
    check("la confirmation dit ce qui a change", texte(r1).includes("C'est noté : 2 ajoutées"));
    check("le menu revient pre-coche sur l'etat enregistre",
          JSON.stringify((menuDe(r1)?.options ?? []).filter((o) => o.default).map((o) => o.value)) === JSON.stringify([MER_SOIR.key, SAM.key]));

    // Decocher retire ; une presence sur une activite commencee ne bouge pas.
    const r2 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [SAM.key], origine(r1)), depot, CFG);
    check("decocher retire la presence", !presences.some((p) => p.occurrenceKey === MER_SOIR.key));
    check("la presence d'une activite commencee reste", presences.some((p) => p.occurrenceKey === LUN.key));
    check("le compteur redescend a 2/2", texte(r2).includes("— 2/2**"));
    check("et le dit", texte(r2).includes("1 retirée"));

    const r3 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [SAM.key], origine(r2)), depot, CFG);
    check("meme choix : rien ne change, et on le dit", texte(r3).includes("Rien n'a changé"));
    check("la derniere ecriture n'a rien ajoute ni retire",
          ecritures[ecritures.length - 1].ajouter.length === 0 && ecritures[ecritures.length - 1].retirer.length === 0);

    const r4 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [], origine(r3)), depot, CFG);
    check("tout decocher retire tout ce qui est modifiable", !presences.some((p) => p.occurrenceKey === SAM.key));
    check("on peut redescendre sous le minimum, le compteur le montre", texte(r4).includes("— 1/2**") && texte(r4).includes("Encore 1 activité"));
  }

  console.log("\nMES PRESENCES : CE QUI NE PEUT PAS CHANGER");
  {
    const { depot, presences } = depotDeTest(PROGRAMME, [pres(SAM)]);
    const vue = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, CFG);

    // Le menu est reste ouvert ; entre-temps, la balade de 21 h a commence.
    const plusTard = { ...CFG, maintenant: { date: "2026-11-04", heure: "21:30" } };
    const r1 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [MER_SOIR.key, SAM.key], origine(vue)), depot, plusTard);
    check("une activite commencee entre-temps n'est pas ajoutee", !presences.some((p) => p.occurrenceKey === MER_SOIR.key));
    check("et ce n'est PAS tu", texte(r1).includes("1 activité n'a pas pu changer"));
    check("le reste du choix est applique", presences.some((p) => p.occurrenceKey === SAM.key));

    // Une cle fabriquee, une activite d'une autre semaine, une annulee : rien.
    const r2 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [SAM.key, "slot-999-2026-11-03", LUN_SUIVANT.key, JEU_ANNULEE.key, LUN.key]), depot, CFG);
    check("aucune cle hors du programme modifiable n'est ecrite",
          !presences.some((p) => ["slot-999-2026-11-03", LUN_SUIVANT.key, JEU_ANNULEE.key, LUN.key].includes(p.occurrenceKey)));
    check("et le refus est annonce", texte(r2).includes("activités n'ont pas pu changer"));

    // Semaine hors bornes ou illisible dans le menu : rien d'ecrit, et on le dit.
    const loin = addDays(LUNDI, 7 * (SEMAINES_FUTURES_MAX + 1));
    for (const brut of [loin, "2026-13-45", "n'importe-quoi"]) {
      const avant = presences.length;
      const r = await traiter(composant(`pres:choix:${brut}`, [ROLE_JOUEUR], [SAM.key]), depot, CFG);
      check(`semaine « ${brut} » refusee, sans rien ecrire`, presences.length === avant && texte(r).includes("rien n'a été enregistré"));
    }

    // Une semaine passee : tout a commence, le menu disparait.
    const deuxPassees = [
      occ({ key: "slot-1-2026-10-26", date: "2026-10-26" }),
      occ({ key: "slot-1-2026-10-31", date: "2026-10-31" }),
    ];
    const passee = await traiter(composant("pres:sem:2026-10-26:p", [ROLE_JOUEUR]), depotDeTest(deuxPassees).depot, CFG);
    check("une semaine passee n'a plus de menu", !menuDe(passee));
    check("et dit pourquoi", texte(passee).includes("ont commencé"));
    check("son etat parle au passe", texte(passee).includes("Semaine terminée : il en a manqué 2."), texte(passee).split("\n")[1]);
  }

  console.log("\nMES PRESENCES : LE ROLE");
  {
    const { depot, presences, ecritures } = depotDeTest(PROGRAMME, [pres(SAM)]);

    // Sans le role : on relit, et on peut RETIRER ce qu'on a annonce — pas s'annoncer.
    const vue = await traiter(composant("pres:p:miennes", [ROLE_INTRUS]), depot, CFG);
    check("sans le role, on relit quand meme sa semaine", texte(vue).includes("Semaine du 2 au 8 novembre"));
    check("le menu ne propose que ses propres presences, pour les retirer",
          JSON.stringify((menuDe(vue)?.options ?? []).map((o) => o.value)) === JSON.stringify([SAM.key]));
    check("et l'explique", texte(vue).includes("tu peux seulement retirer"));

    const r1 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_INTRUS], [SAM.key, DIM.key]), depot, CFG);
    check("s'annoncer sans le role est REFUSE", texte(r1).includes("rôle nécessaire") && texte(r1).includes("Rien n'a été enregistré"));
    check("et rien n'est ecrit, pas meme a moitie", ecritures.length === 0 && presences.length === 1);

    const r2 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_INTRUS], [], origine(vue)), depot, CFG);
    check("retirer sa propre presence sans le role est accepte", presences.length === 0 && texte(r2).includes("1 retirée"));

    const { depot: vide } = depotDeTest();
    const r3 = await traiter(composant("pres:p:miennes", [ROLE_INTRUS]), vide, CFG);
    check("sans role et sans presence : pas de menu, un refus clair", !menuDe(r3) && texte(r3).includes("rôle nécessaire"));

    // Les presences d'un autre compte ne sont jamais touchees.
    const { depot: d4, presences: p4 } = depotDeTest(PROGRAMME, [pres(SAM, AUTRE, "Lyra")]);
    await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], []), d4, CFG);
    check("decocher ne touche jamais la presence d'une autre", p4.length === 1 && p4[0].discordUserId === AUTRE);
  }

  console.log("\nPLUS DE 25 ACTIVITES DANS LA SEMAINE");
  {
    // 30 activites a venir, du jeudi au dimanche.
    const beaucoup = Array.from({ length: 30 }, (_, k) =>
      occ({ key: `extra-${100 + k}`, date: addDays("2026-11-05", k % 4), startTime: `${String(8 + Math.floor(k / 4)).padStart(2, "0")}:00`, title: `Activité ${k + 1}`, kind: "extra", slotId: null }),
    );
    const tri =[...beaucoup].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.key.localeCompare(b.key));
    const vingtSixieme = tri[25];
    const { depot, presences } = depotDeTest(beaucoup, [pres(vingtSixieme)]);

    const vue = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, CFG);
    check("le menu s'arrete a 25", (menuDe(vue)?.options ?? []).length === 25);
    check("et le dit", texte(vue).includes("ne propose que les 25 premières"));
    check("toutes les limites de Discord respectees", respecteLesLimites(vue));

    await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [tri[0].key], origine(vue)), depot, CFG);
    check("une presence HORS du menu n'est pas prise pour decochee", presences.some((p) => p.occurrenceKey === vingtSixieme.key));
    check("le choix dans le menu est applique", presences.some((p) => p.occurrenceKey === tri[0].key));

    // Sans le message d'origine, on retombe sur les 25 premieres : meme garantie.
    await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], []), depot, CFG);
    check("sans message d'origine non plus", presences.some((p) => p.occurrenceKey === vingtSixieme.key));
  }

  console.log("\nNAVIGATION ENTRE LES SEMAINES");
  {
    const { depot, semainesLues } = depotDeTest();
    const r1 = await traiter(composant("pres:sem:2026-11-09:s", [ROLE_JOUEUR]), depot, CFG);
    check("la semaine suivante remplace le message", r1.type === Reponse.MISE_A_JOUR_MESSAGE);
    check("et montre la bonne semaine", texte(r1).includes("Semaine du 9 au 15 novembre 2026"));
    check("son activite y est proposee", (menuDe(r1)?.options ?? []).some((o) => o.value === LUN_SUIVANT.key));
    const nav = boutons(r1);
    check("« Cette semaine » apparait ailleurs que sur la semaine en cours",
          nav.some((b) => b.label === "Cette semaine" && b.custom_id === `pres:sem:${LUNDI}:c`));
    check("aucun identifiant en double, meme quand precedente = cette semaine", respecteLesLimites(r1));
    check("la semaine est lue depuis le depot", semainesLues.includes("2026-11-09"));

    const derniere = addDays(LUNDI, 7 * SEMAINES_FUTURES_MAX);
    const r2 = await traiter(composant(`pres:sem:${derniere}:s`, [ROLE_JOUEUR]), depot, CFG);
    check("a la borne future, « suivante » est grisee", boutons(r2).find((b) => b.label === "Semaine suivante")?.disabled === true);
    check("et « precedente » ne l'est pas", !boutons(r2).find((b) => b.label === "Semaine précédente")?.disabled);

    const premiere = addDays(LUNDI, -7 * SEMAINES_PASSEES_MAX);
    const r3 = await traiter(composant(`pres:sem:${premiere}:p`, [ROLE_JOUEUR]), depot, CFG);
    check("a la borne passee, « precedente » est grisee", boutons(r3).find((b) => b.label === "Semaine précédente")?.disabled === true);

    for (const brut of [addDays(derniere, 7), "2026-13-45", "0000-01-01", "rien"]) {
      const r = await traiter(composant(`pres:sem:${brut}:s`, [ROLE_JOUEUR]), depot, CFG);
      check(`semaine « ${brut} » : la semaine en cours, et on le dit`,
            texte(r).includes("hors de portée") && texte(r).includes("Semaine du 2 au 8 novembre 2026"));
    }

    const r4 = await traiter(composant("pres:sem:2026-11-11:s", [ROLE_JOUEUR]), depot, CFG);
    check("un jour en milieu de semaine ramene a son lundi, sans alerte",
          texte(r4).includes("Semaine du 9 au 15 novembre 2026") && !texte(r4).includes("hors de portée"));

    const vide = await traiter(composant("pres:sem:2026-11-16:s", [ROLE_JOUEUR]), depot, CFG);
    check("une semaine sans activite le dit clairement", texte(vide).includes("Aucune activité au programme pour l'instant"), texte(vide));
    check("et garde la navigation", boutons(vide).length >= 2 && !menuDe(vide));
  }

  console.log("\nUNE BASE INJOIGNABLE");
  {
    const { depot, presences, ecritures } = depotDeTest(PROGRAMME, [pres(SAM)]);
    const enPanne: Depot = { ...depot, semaine: async () => { throw new Error("ECONNREFUSED"); } };
    let leve = false;
    try {
      await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], []), enPanne, CFG);
    } catch {
      leve = true;
    }
    // Un repli vide se lirait « aucune activite » et retirerait SAM : l'erreur doit
    // remonter jusqu'a la route, qui repond par une panne lisible.
    check("une semaine illisible fait LEVER, jamais « aucune activite »", leve);
    check("et rien n'est retire", presences.length === 1 && ecritures.length === 0);

    // L'arrivee et les excuses de la fiche : un contexte vide jugerait « il en a
    // manque 2 » une semaine que l'encadrement a excusee.
    const sansContexte: Depot = { ...depot, contexteDuCompte: async () => { throw new Error("ECONNREFUSED"); } };
    let leve2 = false;
    try {
      await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), sansContexte, CFG);
    } catch {
      leve2 = true;
    }
    check("un contexte de fiche illisible fait LEVER, jamais un verdict invente", leve2);
    let leve3 = false;
    try {
      await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [SAM.key, DIM.key]), sansContexte, CFG);
    } catch {
      leve3 = true;
    }
    check("et pendant un choix aussi, AVANT d'ecrire", leve3 && ecritures.length === 0 && presences.length === 1);

    // Les presences de tous : sans elles, une semaine passee changerait de verdict
    // selon qui la regarde. Illisibles, elles font lever — jamais un verdict de repli.
    const sansTous: Depot = { ...depot, presencesDeTous: async () => { throw new Error("ECONNREFUSED"); } };
    let leve4 = false;
    try {
      await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), sansTous, CFG);
    } catch {
      leve4 = true;
    }
    check("des presences de tous illisibles font LEVER", leve4);
    let leve5 = false;
    try {
      await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [SAM.key, DIM.key]), sansTous, CFG);
    } catch {
      leve5 = true;
    }
    check("et pendant un choix aussi, AVANT d'ecrire", leve5 && ecritures.length === 0 && presences.length === 1);
  }

  console.log("\nUN MENU RESTE OUVERT (#1)");
  {
    // Le menu a ete affiche sans rien de coche ; samedi est annonce SUR LE SITE
    // entre-temps ; elle revient au menu, ou samedi est toujours decoche, et coche dimanche.
    const { depot, presences } = depotDeTest(PROGRAMME);
    const vue = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, CFG);
    surLeSite.annoncer(presences, SAM);
    const r1 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [DIM.key], origine(vue)), depot, CFG);
    check("presence ajoutee sur le site apres l'affichage du menu : gardee",
          presences.some((p) => p.occurrenceKey === SAM.key), presences.map((p) => p.occurrenceKey).join(", "));
    check("le choix fait dans le menu est applique", presences.some((p) => p.occurrenceKey === DIM.key));
    check("et le message ne parle que de ce qui a change ici", texte(r1).includes("C'est noté : 1 ajoutée.") && !texte(r1).includes("retirée"), texte(r1).split("\n")[0]);
    check("il dit que la semaine avait change ailleurs", texte(r1).includes("avait changé ailleurs"));
    check("le menu revient coche d'apres la base", JSON.stringify((menuDe(r1)?.options ?? []).filter((o) => o.default).map((o) => o.value)) === JSON.stringify([SAM.key, DIM.key]));
  }
  {
    // L'inverse : samedi etait coche a l'affichage, retire sur le site entre-temps.
    // Cocher dimanche en plus ne doit pas le remettre.
    const { depot, presences } = depotDeTest(PROGRAMME, [pres(SAM)]);
    const vue = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, CFG);
    surLeSite.retirer(presences, SAM);
    const r1 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [SAM.key, DIM.key], origine(vue)), depot, CFG);
    check("presence retiree sur le site apres l'affichage : pas reajoutee", !presences.some((p) => p.occurrenceKey === SAM.key));
    check("dimanche, coche ici, est ajoute", presences.some((p) => p.occurrenceKey === DIM.key) && texte(r1).includes("1 ajoutée"));
  }
  {
    // Sans le role « declarer » : le reajout de samedi faisait refuser TOUT le choix.
    const { depot, presences, ecritures } = depotDeTest(PROGRAMME, [pres(SAM), pres(DIM)]);
    const vue = await traiter(composant("pres:p:miennes", [ROLE_INTRUS]), depot, CFG);
    surLeSite.retirer(presences, SAM);
    const r1 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_INTRUS], [SAM.key], origine(vue)), depot, CFG);
    check("sans le role, decocher dimanche n'est pas refuse a cause de samedi",
          !texte(r1).includes("Rien n'a été enregistré") && texte(r1).includes("1 retirée"), texte(r1).split("\n")[0]);
    check("dimanche est retire, samedi n'est pas reajoute",
          presences.length === 0 && ecritures.length === 1 && ecritures[0].ajouter.length === 0, JSON.stringify(ecritures));
  }
  {
    // Un message qui porte PLUSIEURS menus : seuls les options et les coches du
    // menu choisi comptent. Un autre menu montrait dimanche coche ; s'il etait
    // melange, dimanche (annonce sur le site depuis) passerait pour decoche ici.
    const { depot, presences } = depotDeTest(PROGRAMME);
    const vue = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, CFG);
    const autreMenu = {
      components: [{
        type: 3,
        custom_id: "pres:choix:2026-11-09",
        options: [
          { label: "Dim", value: DIM.key, default: true },
          { label: "Lun", value: LUN_SUIVANT.key, default: true },
        ],
      }],
    };
    const deuxMenus = { id: "m1", components: [autreMenu, ...composants(vue)] };
    surLeSite.annoncer(presences, DIM);
    await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [], deuxMenus), depot, CFG);
    check("plusieurs menus : celui du choix seul est lu", presences.some((p) => p.occurrenceKey === DIM.key));
  }
  {
    // Un menu illisible (message sans composants) : on retombe sur la comparaison
    // a la base, comme avant.
    const { depot, presences } = depotDeTest(PROGRAMME, [pres(SAM)]);
    await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [DIM.key], { id: "m1", components: [] }), depot, CFG);
    check("sans menu lisible : la base fait foi (samedi decoche = retire)",
          !presences.some((p) => p.occurrenceKey === SAM.key) && presences.some((p) => p.occurrenceKey === DIM.key));
  }
  {
    // Une option que le menu montrait, devenue non modifiable : dit, pas tue.
    const { depot, presences } = depotDeTest(PROGRAMME);
    const vue = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, CFG);
    const plusTard = { ...CFG, maintenant: { date: "2026-11-07", heure: "21:30" } };
    const r1 = await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [SAM.key, DIM.key], origine(vue)), depot, plusTard);
    check("une option commencee depuis l'affichage n'est pas ecrite", !presences.some((p) => p.occurrenceKey === SAM.key));
    check("les autres le sont", presences.some((p) => p.occurrenceKey === DIM.key));
    check("et c'est dit", texte(r1).includes("1 activité n'a pas pu changer"));
  }

  console.log("\nLE COMPTEUR DIT LE VRAI (#2, #9)");
  {
    const { depot } = depotDeTest(PROGRAMME);

    // (a) Une semaine a venir sans aucune activite.
    const a = texte(await traiter(composant("pres:sem:2026-11-16:s", [ROLE_JOUEUR]), depot, CFG));
    check("(a) semaine a venir vide : pas « Encore 2 activités à choisir »", !a.includes("Encore"), a.split("\n")[1]);
    check("(a) elle dit qu'il n'y a rien au programme", a.includes("Aucune activité au programme pour l'instant"));
    check("(a) et pas « tout a commencé »", !a.includes("ont commencé"));

    // (b) Dimanche 20 h : tout a commence, rien d'annonce.
    const dimSoir = { ...CFG, maintenant: { date: "2026-11-08", heure: "20:00" } };
    const rb = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, dimSoir);
    const b = texte(rb);
    check("(b) dimanche soir : pas « Encore 2 activités à choisir »", !b.includes("Encore"), b.split("\n")[1]);
    check("(b) il dit qu'il en manque et que plus rien n'est ouvert",
          b.includes("Il en manque 2, et plus aucune activité n'est ouverte cette semaine"));
    check("(b) le pied dit la meme chose", b.includes("Toutes les activités de cette semaine ont commencé") && !menuDe(rb));

    // (c) Une semaine passee sans activite, ou avec une seule : l'admin ne la juge pas.
    const c1 = texte(await traiter(composant("pres:sem:2026-10-19:p", [ROLE_JOUEUR]), depot, CFG));
    check("(c) semaine passee vide : pas « il en manquait 2 »", !/manqu/.test(c1), c1.split("\n")[1]);
    check("(c) elle dit qu'il n'y avait rien", c1.includes("Aucune activité n'était au programme"));
    const uneSeule = depotDeTest([occ({ key: "slot-1-2026-10-26", date: "2026-10-26" })]).depot;
    const c2 = texte(await traiter(composant("pres:sem:2026-10-26:p", [ROLE_JOUEUR]), uneSeule, CFG));
    check("(c) une seule activite au programme : non exigee, comme dans l'admin",
          c2.includes("Moins de 2 activités au programme : semaine non exigée") && !/manqu/.test(c2), c2.split("\n")[1]);

    // (d) Le pied d'une semaine sans activite, mais avec une ligne a montrer
    // (une seance annulee ou elle s'etait annoncee).
    const seuleAnnulee = depotDeTest([JEU_ANNULEE], [pres(JEU_ANNULEE)]).depot;
    const d = texte(await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), seuleAnnulee, CFG));
    check("(d) le pied ne dit pas « tout a commencé » d'une semaine sans activite",
          !d.includes("ont commencé") && d.includes("aucune activité à choisir cette semaine"), d);
    check("(d) ni la legende des activites a choisir", !d.includes("pas choisie"));
  }

  console.log("\nLE BOT JUGE COMME L'ADMIN (#8)");
  {
    const PASSE = "2026-10-26";
    const deuxPassees = [
      occ({ key: "slot-1-2026-10-26", date: "2026-10-26" }),
      occ({ key: "slot-1-2026-10-31", date: "2026-10-31" }),
    ];
    const programme = [...deuxPassees, ...PROGRAMME];

    const excusee = depotDeTest(programme, [], {}, { [MOI]: { arriveeLe: "2026-01-05", excusees: [PASSE, LUNDI] } });
    const e1 = texte(await traiter(composant(`pres:sem:${PASSE}:p`, [ROLE_JOUEUR]), excusee.depot, CFG));
    check("une semaine passee excusee se dit excusee", e1.includes("Semaine excusée par l'encadrement : pas exigée") && !/manqu/.test(e1), e1.split("\n")[1]);
    const e2 = texte(await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), excusee.depot, CFG));
    check("la semaine en cours excusee aussi, sans « Encore 2 »", e2.includes("Semaine excusée") && !e2.includes("Encore"), e2.split("\n")[1]);
    check("le contexte est lu pour CE compte et CETTE semaine",
          excusee.contextesLus.every((c) => c.compte === MOI && c.debut === c.fin) &&
          excusee.contextesLus.some((c) => c.debut === PASSE) && excusee.contextesLus.some((c) => c.debut === LUNDI));

    const arrivee = depotDeTest(programme, [], {}, { [MOI]: { arriveeLe: "2026-11-03", excusees: [] } });
    const a1 = texte(await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), arrivee.depot, CFG));
    check("la semaine d'arrivee n'est pas exigee", a1.includes("Semaine d'arrivée : pas exigée"), a1.split("\n")[1]);
    const a2 = texte(await traiter(composant(`pres:sem:${PASSE}:p`, [ROLE_JOUEUR]), arrivee.depot, CFG));
    check("avant l'arrivee non plus", a2.includes("Pas encore arrivée au club") && !/manqu/.test(a2), a2.split("\n")[1]);

    // Un autre compte n'herite pas des excuses de cette fiche — ni de son verdict :
    // sans fiche active, l'admin ne le juge JAMAIS (ni ✓ ni ✗), donc le bot non plus.
    const autre = texte(await traiter(composant(`pres:sem:${PASSE}:p`, [ROLE_JOUEUR], undefined, undefined, AUTRE), excusee.depot, CFG));
    check("les excuses d'une fiche ne valent que pour son compte", !autre.includes("Semaine excusée"), autre.split("\n")[1]);
    check("un compte sans fiche active n'est pas juge : ni « manqué » ni « Encore »",
          autre.includes("Pas de fiche de membre active : semaine non jugée") && !/manqu/.test(autre) && !autre.includes("Encore"),
          autre.split("\n")[1]);

    // Une semaine NON exigee le reste meme remplie : l'admin la dit « excusee », pas « reussie ».
    const remplie = depotDeTest(programme, deuxPassees.map((o) => pres(o)), {}, { [MOI]: { arriveeLe: null, excusees: [PASSE] } });
    const r1 = texte(await traiter(composant(`pres:sem:${PASSE}:p`, [ROLE_JOUEUR]), remplie.depot, CFG));
    check("excusee et remplie : le compteur dit 2/2, la phrase dit excusee",
          r1.includes("— 2/2**") && r1.includes("Semaine excusée par l'encadrement : pas exigée") && !r1.includes("Obligation remplie"),
          r1.split("\n")[1]);
    check("et pas de coche : l'admin n'en montre pas pour une semaine non exigee", !r1.includes("✔️"), r1.split("\n")[1]);

    // La semaine d'arrivee remplie : meme neutralite.
    const recrue = depotDeTest(programme, [pres(LUN), pres(MER_SOIR)], {}, { [MOI]: { arriveeLe: "2026-11-03", excusees: [] } });
    const rc = texte(await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), recrue.depot, CFG));
    check("semaine d'arrivee remplie : 2/2, « pas exigee », ni coche ni « Obligation remplie »",
          rc.includes("— 2/2**") && rc.includes("Semaine d'arrivée : pas exigée") && !rc.includes("✔️") && !rc.includes("Obligation remplie"),
          rc.split("\n").slice(0, 2).join(" | "));
  }

  console.log("\nUN COMPTE SANS FICHE ACTIVE N'EST PAS JUGE (D1)");
  {
    const PASSE = "2026-10-26";
    const deuxPassees = [
      occ({ key: "slot-1-2026-10-26", date: "2026-10-26" }),
      occ({ key: "slot-1-2026-10-31", date: "2026-10-31" }),
    ];
    const programme = [...deuxPassees, ...PROGRAMME];
    const SANS_FICHE = "Pas de fiche de membre active : semaine non jugée";
    const verdict = (t: string) => /manqu|Encore|Obligation remplie|✔️|Il en manque/.test(t);

    // Le scenario releve : un compte du serveur sans fiche active ouvre « Mes présences »,
    // puis « Semaine précédente ». Il n'a ni arrivée ni excuse : « il en a manqué 2 ».
    const { depot } = depotDeTest(programme, []);
    const passee = texte(await traiter(composant(`pres:sem:${PASSE}:p`, [ROLE_JOUEUR], undefined, undefined, AUTRE), depot, CFG));
    check("semaine passee : la mention sans obligation", passee.includes(SANS_FICHE), passee.split("\n")[1]);
    check("semaine passee : aucun verdict", !verdict(passee), passee.split("\n")[1]);
    check("le N/2 reste", passee.includes("— 0/2**"));
    check("et la liste des activites aussi", passee.includes("▫️ Lun 26 oct.") && passee.includes("Sam 31 oct."));

    const courantReponse = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR], undefined, undefined, AUTRE), depot, CFG);
    const courante = texte(courantReponse);
    check("semaine en cours : pas de « Encore 2 activités à choisir »", courante.includes(SANS_FICHE) && !verdict(courante), courante.split("\n")[1]);
    check("elle garde son menu : on peut s'annoncer sans etre jugee", (menuDe(courantReponse)?.options ?? []).length > 0);

    // Obligation « remplie » : un constat que l'admin ne fait pas pour ce compte.
    const { depot: remplie } = depotDeTest(programme, deuxPassees.map((o) => pres(o, AUTRE, "Lyra")));
    const r2 = texte(await traiter(composant(`pres:sem:${PASSE}:p`, [ROLE_JOUEUR], undefined, undefined, AUTRE), remplie, CFG));
    check("2/2 sans fiche active : ni coche ni « Obligation remplie »",
          r2.includes("— 2/2**") && r2.includes(SANS_FICHE) && !verdict(r2), r2.split("\n")[1]);

    // Une semaine a venir sans aucune activite : la phrase ne parle pas du programme, le pied si.
    const vide = texte(await traiter(composant("pres:sem:2026-11-16:s", [ROLE_JOUEUR], undefined, undefined, AUTRE), depot, CFG));
    check("semaine vide sans fiche active : la mention ET l'absence d'activite",
          vide.includes(SANS_FICHE) && vide.includes("aucune activité à choisir") && !verdict(vide), vide);

    // Une fiche PARTIE (« A quitté le club », recalée) est desactivee : `contexteDuCompte`
    // ne la voit plus, exactement comme un compte jamais relie.
    const partie = depotDeTest(programme, [], {}, { [MOI]: null });
    const p1 = texte(await traiter(composant(`pres:sem:${PASSE}:p`, [ROLE_JOUEUR]), partie.depot, CFG));
    check("fiche partie, semaine passee : non jugee", p1.includes(SANS_FICHE) && !verdict(p1), p1.split("\n")[1]);
    const p2 = texte(await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), partie.depot, CFG));
    check("fiche partie, semaine en cours : non jugee non plus", p2.includes(SANS_FICHE) && !verdict(p2), p2.split("\n")[1]);

    // Le meme parcours avec une fiche ACTIVE reste juge : la mention ne s'applique qu'a l'absence de fiche.
    const active = depotDeTest(programme, []);
    const a1 = texte(await traiter(composant(`pres:sem:${PASSE}:p`, [ROLE_JOUEUR]), active.depot, CFG));
    check("avec une fiche active, la semaine passee est jugee", a1.includes("Semaine terminée : il en a manqué 2") && !a1.includes(SANS_FICHE), a1.split("\n")[1]);

    // Apres un choix dans le menu, la vue qui revient ne juge pas davantage.
    const { depot: dChoix, presences } = depotDeTest(programme, []);
    const vue = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR], undefined, undefined, AUTRE), dChoix, CFG);
    const apres = texte(await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [MER_SOIR.key, SAM.key], origine(vue), AUTRE), dChoix, CFG));
    check("le choix est enregistre", presences.filter((p) => p.discordUserId === AUTRE).length === 2 && apres.includes("C'est noté : 2 ajoutées"));
    check("et la vue qui suit ne juge pas non plus", apres.includes("— 2/2**") && apres.includes(SANS_FICHE) && !verdict(apres), apres.split("\n").slice(0, 4).join(" | "));
  }

  console.log("\nLE VERDICT NE DEPEND PAS DE QUI REGARDE (D2)");
  {
    // La semaine du 26 octobre avait 2 activites. Le samedi est mis « au repos » APRES COUP :
    // le programme recalcule n'en compte plus qu'une.
    const PASSE = "2026-10-26";
    const lundiPasse = occ({ key: "slot-1-2026-10-26", date: "2026-10-26" });
    const samediRetire = occ({ key: "slot-1-2026-10-31", date: "2026-10-31" });
    const samediAuRepos = { ...samediRetire, title: "Repos", category: "repos" };
    const programme = [lundiPasse, samediAuRepos, ...PROGRAMME];
    const FICHES_ACTIVES = { [AUTRE]: FICHE_SIMPLE, [TROISIEME]: FICHE_SIMPLE };

    // MOI n'est venue qu'au lundi ; AUTRE est venue au samedi, qui a donc eu lieu.
    const initiales = [pres(lundiPasse), pres(samediRetire, AUTRE, "Lyra")];
    const { depot, tousLus } = depotDeTest(programme, initiales, {}, FICHES_ACTIVES);
    const vue = (compte: string) =>
      traiter(composant(`pres:sem:${PASSE}:p`, [ROLE_JOUEUR], undefined, undefined, compte), depot, CFG).then(texte);

    const moi = await vue(MOI);
    check("la semaine garde son verdict « jugee » : il en a manque 1",
          moi.includes("— 1/2**") && moi.includes("Semaine terminée : il en a manqué 1"), moi.split("\n").slice(0, 2).join(" | "));
    check("elle ne bascule pas en « moins de 2 activites »", !moi.includes("Moins de 2 activités"));
    const troisieme = await vue(TROISIEME);
    check("meme verdict pour qui n'a fait AUCUNE des deux : il en a manque 2",
          troisieme.includes("Semaine terminée : il en a manqué 2") && !troisieme.includes("Moins de 2 activités"),
          troisieme.split("\n").slice(0, 2).join(" | "));
    check("les presences de tous sont lues sur la semaine, par le depot",
          tousLus.some((l) => l.debut === PASSE && l.fin === addDays(PASSE, 6)), JSON.stringify(tousLus));

    // Le contraste : si personne n'etait au samedi, rien ne dit qu'il a eu lieu.
    const { depot: seule } = depotDeTest(programme, [pres(lundiPasse)]);
    const t = texte(await traiter(composant(`pres:sem:${PASSE}:p`, [ROLE_JOUEUR]), seule, CFG));
    check("sans personne a l'activite retiree, la semaine n'est pas exigee",
          t.includes("Moins de 2 activités au programme : semaine non exigée"), t.split("\n")[1]);

    // Le meme choix de menu, sur la semaine en cours, lit aussi les presences de tous.
    const { depot: dChoix, tousLus: lusChoix } = depotDeTest(PROGRAMME, [pres(LUN)]);
    await traiter(composant(`pres:choix:${LUNDI}`, [ROLE_JOUEUR], [SAM.key]), dChoix, CFG);
    check("un choix dans le menu aussi", lusChoix.some((l) => l.debut === LUNDI && l.fin === addDays(LUNDI, 6)));
  }

  console.log("\nLE PASSE FIGE (#6)");
  {
    // Mardi 3 : une activite faite, dont le creneau a disparu du programme depuis.
    // Vendredi 6 : idem, mais le jour n'est pas encore passe.
    const disparueFaite = { discordUserId: MOI, discordUsername: "Katarina", occurrenceKey: "slot-9-2026-11-03", date: "2026-11-03" };
    const disparueAVenir = { discordUserId: MOI, discordUsername: "Katarina", occurrenceKey: "slot-9-2026-11-06", date: "2026-11-06" };
    const { depot } = depotDeTest(PROGRAMME, [pres(LUN), disparueFaite, disparueAVenir]);
    const t = texte(await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, CFG));
    check("une activite faite, retiree du programme depuis, compte encore", t.includes("— 2/2**") && t.includes("Obligation remplie"), t.split("\n")[0]);
    check("et la liste la montre comme comptee", t.includes("✅ Mar 3 nov. · activité — retirée du programme depuis, compte toujours"));
    check("une activite retiree d'un jour a venir ne compte pas, et le dit", t.includes("~~Ven 6 nov. · activité~~ — retirée du programme, ne compte pas"));

    // Une semaine passee : la presence sur une seance ANNULEE ne compte pas, celle
    // sur un creneau supprime compte.
    const annuleePassee = occ({ key: "slot-3-2026-10-27", date: "2026-10-27", cancelled: true, reason: "Pluie" });
    const auProgramme = occ({ key: "slot-1-2026-10-26", date: "2026-10-26" });
    const autre = occ({ key: "slot-1-2026-10-31", date: "2026-10-31" });
    const { depot: d2 } = depotDeTest(
      [auProgramme, autre, annuleePassee],
      [pres(annuleePassee), { discordUserId: MOI, discordUsername: "Katarina", occurrenceKey: "slot-8-2026-10-29", date: "2026-10-29" }],
    );
    const t2 = texte(await traiter(composant("pres:sem:2026-10-26:p", [ROLE_JOUEUR]), d2, CFG));
    check("semaine passee : le creneau supprime compte, la seance annulee non", t2.includes("— 1/2**"), t2.split("\n")[0]);
    check("les deux lignes le disent", t2.includes("annulée, ne compte plus") && t2.includes("compte toujours"));
  }

  console.log("\nLES REPOS NE SONT PAS DES ACTIVITES (#3)");
  {
    const REPOS_SAM = occ({ key: "slot-5-2026-11-14", date: "2026-11-14", startTime: "00:00", endTime: "22:00", title: "Repos", category: "repos" });
    const REPOS_VEN = occ({ key: "slot-5-2026-11-06", date: "2026-11-06", startTime: "00:00", endTime: "22:00", title: "Repos", category: "repos" });
    const REPOS_MER = occ({ key: "slot-6-2026-11-04", date: "2026-11-04", startTime: "16:00", endTime: "20:00", title: "Repos", category: "repos" });
    const { depot } = depotDeTest([...PROGRAMME, REPOS_SAM, REPOS_VEN, REPOS_MER]);

    const seulRepos = await traiter(composant("pres:sem:2026-11-09:s", [ROLE_JOUEUR]), depotDeTest([REPOS_SAM]).depot, CFG);
    const t1 = texte(seulRepos);
    check("une semaine de seul Repos n'affiche pas le Repos", !t1.includes("Repos") && !t1.includes("▫️"), t1);
    check("ni menu, ni « tout a commencé »", !menuDe(seulRepos) && !t1.includes("ont commencé"));
    check("elle dit qu'il n'y a pas d'activite", t1.includes("Aucune activité au programme pour l'instant"));

    const r2 = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, CFG);
    check("un Repos au milieu de la semaine n'est pas liste", !texte(r2).includes("Repos"));
    check("ni propose dans le menu", !(menuDe(r2)?.options ?? []).some((o) => o.value === REPOS_VEN.key));

    const p1 = texte(await traiter(commande("presents", [ROLE_MODO], [{ name: "jour", type: 3, value: "14/11" }]), depot, CFG));
    check("/presents d'un jour de seul Repos : aucune activite", p1.includes("Aucune activité au programme") && !p1.includes("Repos"), p1);
    const p2 = texte(await traiter(commande("presents", [ROLE_MODO]), depot, CFG));
    check("/presents ne liste pas un Repos entre deux activites",
          !p2.includes("Repos") && p2.includes("Saut") && p2.includes("Balade"), p2);
  }

  console.log("\nLE MARKDOWN D'UN NOM (#5, #12)");
  {
    const PIEGE = "[Lyra](https://phish.example/login)";
    check("un lien masque est neutralise",
          echapperMarkdown(PIEGE) === "\\[Lyra\\]\\(https://phish.example/login\\)", echapperMarkdown(PIEGE));
    check("une mention ou un salon s'affichent en clair",
          echapperMarkdown("<@123456789012345678> <#1500000000000000001> <t:1789000000>") ===
            "\\<@123456789012345678\\> \\<#1500000000000000001\\> \\<t:1789000000\\>");
    for (const [brut, attendu] of [
      ["# Titre", "\\# Titre"],
      ["## Titre", "\\## Titre"],
      ["-# petit", "\\-# petit"],
      ["> cite", "\\> cite"],
      ["- puce", "\\- puce"],
      ["1. un", "1\\. un"],
      ["  - en retrait", "  \\- en retrait"],
      ["a\n# b", "a\n\\# b"],
    ]) {
      check(`en tete de ligne : « ${brut.replace("\n", "↵")} »`, echapperMarkdown(brut) === attendu, echapperMarkdown(brut));
    }
    check("un tiret ou un diese au milieu d'un nom ne change rien",
          echapperMarkdown("Marie-Anne #1") === "Marie-Anne #1");

    const { depot } = depotDeTest(PROGRAMME, [pres(MER_SOIR, AUTRE, PIEGE), pres(MER_SOIR, TROISIEME, "# Zoé")]);
    const t = texte(await traiter(commande("presents", [ROLE_MODO]), depot, CFG));
    check("/presents : aucun lien masque dans la liste", !/(^|[^\\])\]\(/.test(t) && t.includes("\\[Lyra\\]"), t);
    check("/presents : un nom en « # » ne fait pas de titre", t.includes("\\# Zoé"));
  }

  console.log("\n/PRESENTS : QUI VIENT");
  {
    const { depot } = depotDeTest(
      PROGRAMME,
      [pres(MER_SOIR, MOI, "Katarina"), pres(MER_SOIR, AUTRE, "lyra_du_63"), pres(MER_SOIR, TROISIEME, "*Zoé*"), pres(JEU_ANNULEE, AUTRE, "lyra_du_63")],
      { [AUTRE]: "Lyra Moonfield" },
    );

    const r1 = await traiter(commande("presents", [ROLE_MODO]), depot, CFG);
    const t1 = texte(r1);
    check("sans argument, c'est aujourd'hui", t1.includes("Présences annoncées aujourd'hui"));
    check("le compte des presentes", t1.includes("Balade** — 3 :"));
    check("le nom de la FICHE quand le compte est relie", t1.includes("Lyra Moonfield") && !t1.includes("lyra_du_63"));
    check("le pseudo sinon", t1.includes("Katarina"));
    check("un pseudo ne passe pas en italique", t1.includes("\\*Zoé\\*"));
    check("tries par nom", t1.indexOf("Katarina") < t1.indexOf("Lyra Moonfield"));
    check("une activite sans personne le dit", t1.includes("Saut** — personne pour l'instant"));
    check("l'ordre des activites suit l'heure", t1.indexOf("Saut") < t1.indexOf("Balade"));
    check("le listage reste ephemere", estEphemere(r1));

    const r2 = await traiter(commande("presents", [ROLE_MODO], [{ name: "jour", type: 3, value: "05/11" }]), depot, CFG);
    check("un autre jour est nomme", texte(r2).includes("le jeudi 5 novembre"));
    check("une seance annulee est signalee, sans liste", texte(r2).includes("🚫") && texte(r2).includes("annulée") && !texte(r2).includes("Lyra"));

    const r3 = await traiter(commande("presents", [ROLE_MODO], [{ name: "jour", type: 3, value: "demain" }]), depot, CFG);
    check("« demain » est compris", texte(r3).includes("Présences annoncées le jeudi 5 novembre"));

    const r4 = await traiter(commande("presents", [ROLE_MODO], [{ name: "jour", type: 3, value: "03/11" }]), depot, CFG);
    check("journee sans activite", texte(r4).includes("Aucune activité au programme le mardi 3 novembre"));

    const r5 = await traiter(commande("presents", [ROLE_MODO], [{ name: "jour", type: 3, value: "32/13" }]), depot, CFG);
    check("jour hors calendrier refuse, avec des exemples", texte(r5).includes("n'existe pas dans le calendrier") && texte(r5).includes("Exemples"));

    const r6 = await traiter(commande("presents", [ROLE_MODO], [{ name: "jour", type: 3, value: "0000-01-01" }]), depot, CFG);
    check("une date valide mais hors du calendrier utilisable est refusee", texte(r6).includes("hors du calendrier"));

    const r7 = await traiter(commande("presents", [ROLE_MODO], [{ name: "jour", type: 3, value: "02/11/2027" }]), depot, CFG);
    check("une autre annee est precisee", texte(r7).includes("2 novembre 2027"));
  }

  console.log("\nSALON AUTORISE");
  {
    const { depot } = depotDeTest();

    const bon = await traiter(commande("presents", [ROLE_MODO], undefined, SALON), depot, CFG_SALON);
    check("commande dans le bon salon acceptee", !texte(bon).includes("ne s'utilisent que dans"));

    const mauvais = await traiter(commande("presents", [ROLE_MODO], undefined, AUTRE_SALON), depot, CFG_SALON);
    check("commande dans un autre salon refusee", texte(mauvais).includes("ne s'utilisent que dans"));
    check("le refus pointe le bon salon", texte(mauvais).includes(`<#${SALON}>`));

    const panneau = await traiter(commande("panneau-presences", [ROLE_MODO], undefined, AUTRE_SALON), depot, CFG_SALON);
    check("publier le panneau ailleurs est refuse", texte(panneau).includes("ne s'utilisent que dans"));

    const mienne = await traiter(commande("presences", [ROLE_JOUEUR], undefined, AUTRE_SALON), depot, CFG_SALON);
    check("/presences aussi", texte(mienne).includes("ne s'utilisent que dans"));

    const partout = await traiter(commande("presents", [ROLE_MODO], undefined, AUTRE_SALON), depot, CFG);
    check("sans salon configure, tout passe", !texte(partout).includes("ne s'utilisent que dans"));

    // Les composants ne sont pas reverifies : le panneau vit deja dans le bon salon,
    // et un reglage change en cours de route ne doit pas casser un choix ouvert.
    const suite = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), depot, CFG_SALON);
    check("le parcours engage n'est pas interrompu", !texte(suite).includes("ne s'utilisent que dans"));
  }

  console.log("\nLONGUEUR DES MESSAGES");
  {
    // Le pire cas realiste de /presents : une soiree tres suivie, des pseudos longs.
    const soiree = [
      occ({ key: "extra-1", date: "2026-11-04", startTime: "19:00", title: "T".repeat(191), kind: "extra" }),
      occ({ key: "extra-2", date: "2026-11-04", startTime: "20:00", title: "Balade", kind: "extra" }),
      occ({ key: "extra-3", date: "2026-11-04", startTime: "21:00", title: "Gala", kind: "extra" }),
    ];
    const foule = soiree.flatMap((o) =>
      Array.from({ length: 60 }, (_, k) => ({
        discordUserId: String(100000000000000000 + k),
        discordUsername: `${"P".repeat(90)}${k}`,
        occurrenceKey: o.key,
        date: o.date,
      })),
    );
    const { depot } = depotDeTest(soiree, foule);
    const r1 = await traiter(commande("presents", [ROLE_MODO]), depot, CFG);
    const c1 = texte(r1);
    check("/presents reste sous la limite", c1.length <= MAX_CONTENU, `${c1.length} caracteres`);
    check("les TROIS activites restent visibles", c1.includes("Balade") && c1.includes("Gala") && c1.includes("TTTT"));
    check("chacune annonce son vrai nombre", (c1.match(/ — 60 : /g) ?? []).length === 3);
    check("les listes coupees disent combien elles taisent", /… et \d+ autres/.test(c1));

    // Une semaine chargee, des titres demesures : le message ET le menu tiennent.
    const chargee = Array.from({ length: 40 }, (_, k) =>
      occ({ key: `extra-${200 + k}`, date: addDays("2026-11-05", k % 4), startTime: `${String(6 + Math.floor(k / 4)).padStart(2, "0")}:30`, title: "Titre très long ".repeat(12), kind: "extra" }),
    );
    const { depot: d2 } = depotDeTest(chargee);
    const r2 = await traiter(composant("pres:p:miennes", [ROLE_JOUEUR]), d2, CFG);
    check("« Mes présences » reste sous la limite", texte(r2).length <= MAX_CONTENU, `${texte(r2).length} caracteres`);
    check("le compteur survit a la troncature", texte(r2).includes("— 0/2**"));
    check("les limites du menu sont respectees", respecteLesLimites(r2));

    check("une seule ligne tenant juste passe entiere",
          contenuBorne("t: ", ["a".repeat(1800)]).includes("a".repeat(1800)));
    check("un en-tete demesure reste borne",
          contenuBorne("E".repeat(2500), ["ligne"]).length <= MAX_CONTENU);
    check("aucune ligne ne rend une chaine vide", contenuBorne("Rien.", []) === "Rien.");
    check("une liste de noms se coupe a la frontiere d'un nom",
          listeBornee(["Marie", "Julie", "Lucie", "Anna"], 19) === "Marie … et 3 autres",
          listeBornee(["Marie", "Julie", "Lucie", "Anna"], 19));
    check("le markdown d'un pseudo est neutralise", echapperMarkdown("__a*b~c`d|e\\") === "\\_\\_a\\*b\\~c\\`d\\|e\\\\");
  }

  console.log("");
  console.log(ko === 0 ? "=> TOUT PASSE" : `=> ${ko} ECHEC(S)`);
  process.exit(ko === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
