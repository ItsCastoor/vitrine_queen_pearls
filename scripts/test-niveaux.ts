import {
  IDS_NIVEAUX,
  NIVEAUX,
  estNiveau,
  libelleDuNiveau,
  niveauALEntree,
  niveauSuivant,
  niveauxVisibles,
  normaliserNiveau,
  peutVoir,
} from "@/lib/niveaux";
import {
  LONGUEUR_LIEN_MAX,
  LONGUEUR_NOM_MAX,
  appliquerFigure,
  groupesPourLecteur,
  lienSur,
  type Figure,
} from "@/lib/dictionnaire/core";
import { appliquerSuiviDeLaFiche } from "@/lib/admin/suivi-fiche";
import { ALL_MODULES } from "@/lib/auth/modules";
import { RESOURCE_NAV, getResource } from "@/lib/admin/registry";
import { readFileSync } from "node:fs";
import {
  lireRolesNiveaux,
  niveauASynchroniser,
  pireEtat,
  planDesRoles,
  retirerRolesDeNiveau,
  synchroniserRoleDeNiveau,
  type DependancesRoles,
  type RolesNiveaux,
} from "@/lib/discord/niveaux";
import { AVERTISSEMENTS_ROLES, ETATS_A_SIGNALER } from "@/lib/discord/niveaux-messages";
import { messageDe } from "@/lib/messages";

/**
 * Tests des niveaux, du Dictionnaire et des roles Discord de niveau.
 * `npm run test:niveaux`. Sans base ni reseau (le `fetch` de Discord est injecte).
 */

let ko = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "OK   " : "ECHEC"}  ${label}${detail ? "  " + detail : ""}`);
  if (!ok) ko++;
};
const memes = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

console.log("NIVEAUX");
check("trois niveaux, du plus bas au plus haut", memes(IDS_NIVEAUX, ["debutant", "intermediaire", "avance"]));
check("rangs 1, 2, 3", memes(NIVEAUX.map((n) => n.rang), [1, 2, 3]));
check("estNiveau accepte les trois, refuse le reste",
      IDS_NIVEAUX.every(estNiveau) && !estNiveau("expert") && !estNiveau("") && !estNiveau(null) && !estNiveau(2) && !estNiveau("Avance"));
check("normaliserNiveau : connu gardé, inconnu = rien", normaliserNiveau("avance") === "avance" && normaliserNiveau("expert") === null && normaliserNiveau(undefined) === null);
check("libellés avec accents", libelleDuNiveau("intermediaire") === "Intermédiaire" && libelleDuNiveau("avance") === "Avancé");
check("niveau suivant : débutant → intermédiaire → avancé → rien",
      niveauSuivant("debutant") === "intermediaire" && niveauSuivant("intermediaire") === "avance" && niveauSuivant("avance") === null);

console.log("");
console.log("QUI VOIT QUOI");
const voit = (niveau: unknown, estStaff = false) => niveauxVisibles({ niveau, estStaff });
check("débutant : son niveau seulement", memes(voit("debutant"), ["debutant"]));
check("intermédiaire : le sien et celui en dessous", memes(voit("intermediaire"), ["debutant", "intermediaire"]));
check("avancé : les deux niveaux en dessous aussi", memes(voit("avance"), ["debutant", "intermediaire", "avance"]));
check("sans niveau : compte comme débutant, jamais plus", memes(voit(null), ["debutant"]) && memes(voit(undefined), ["debutant"]));
check("niveau illisible en base : débutant, jamais tout", memes(voit("n'importe quoi"), ["debutant"]) && memes(voit(""), ["debutant"]) && memes(voit(3), ["debutant"]));
check("le staff voit tout, quel que soit le niveau de sa fiche",
      [null, "debutant", "intermediaire", "avance", "bidon"].every((n) => memes(voit(n, true), ["debutant", "intermediaire", "avance"])));
check("peutVoir : un débutant ne voit ni l'intermédiaire ni l'avancé",
      peutVoir({ niveau: "debutant", estStaff: false }, "debutant")
        && !peutVoir({ niveau: "debutant", estStaff: false }, "intermediaire")
        && !peutVoir({ niveau: "debutant", estStaff: false }, "avance"));
check("peutVoir : un intermédiaire ne voit pas l'avancé", !peutVoir({ niveau: "intermediaire", estStaff: false }, "avance"));
check("le niveau d'entrée : saisi gardé", niveauALEntree("avance", false) === "avance" && niveauALEntree("intermediaire", true) === "intermediaire");
check("le niveau d'entrée : vide = débutant pour une membre", niveauALEntree(null, false) === "debutant" && niveauALEntree("bidon", false) === "debutant");
check("le niveau d'entrée : vide reste vide pour le staff", niveauALEntree(null, true) === null);

console.log("");
console.log("FICHE : NIVEAU A L'ENREGISTREMENT");
{
  const jour = "2026-12-12";
  const enregistrer = (v: Record<string, unknown>, etaitActive: boolean | null) => {
    appliquerSuiviDeLaFiche(v, etaitActive, jour);
    return v.niveau;
  };
  check("création active, sans niveau : débutante", enregistrer({ isActive: true, isStaff: false, niveau: null }, null) === "debutant");
  check("création active, niveau saisi : gardé", enregistrer({ isActive: true, isStaff: false, niveau: "avance" }, null) === "avance");
  check("création active d'une fiche de staff, sans niveau : reste vide", enregistrer({ isActive: true, isStaff: true, niveau: null }, null) === null);
  check("création inactive (brouillon) : pas de niveau d'office", enregistrer({ isActive: false, isStaff: false, niveau: null }, null) === null);
  check("activation d'une fiche inactive : débutante", enregistrer({ isActive: true, isStaff: false, niveau: null }, false) === "debutant");
  check("fiche déjà active, niveau vidé : reste vide (geste voulu)", enregistrer({ isActive: true, isStaff: false, niveau: null }, true) === null);
  check("fiche déjà active, niveau changé : gardé", enregistrer({ isActive: true, isStaff: false, niveau: "intermediaire" }, true) === "intermediaire");
  check("valeur trafiquée sur une fiche déjà active : ramenée à rien", enregistrer({ isActive: true, isStaff: false, niveau: "root" }, true) === null);
  check("valeur trafiquée à l'entrée : débutante, pas de niveau inventé", enregistrer({ isActive: true, isStaff: false, niveau: "root" }, null) === "debutant");
  {
    const v: Record<string, unknown> = { isActive: true, isStaff: false };
    appliquerSuiviDeLaFiche(v, null, jour);
    check("un enregistrement qui n'envoie pas de niveau ne l'invente pas", !("niveau" in v));
  }
  check("une fiche qui part (départ) n'entre nulle part : pas de niveau d'office",
        enregistrer({ isActive: true, isStaff: false, niveau: null, depart: "quitte" }, null) === null);
}

console.log("");
console.log("DICTIONNAIRE : LIENS ET ENREGISTREMENT");
check("https accepté", lienSur("https://exemple.org/video") === "https://exemple.org/video");
check("http accepté", lienSur("http://exemple.org/") === "http://exemple.org/");
check("espaces autour retirés", lienSur("  https://exemple.org/a  ") === "https://exemple.org/a");
check("javascript: refusé", lienSur("javascript:alert(1)") === null);
check("data: refusé", lienSur("data:text/html,<b>x</b>") === null);
check("adresse relative ou texte libre refusés", lienSur("/uploads/x.mp4") === null && lienSur("pas un lien") === null);
check("vide, espaces, null : rien", lienSur("") === null && lienSur("   ") === null && lienSur(null) === null && lienSur(undefined) === null);
{
  const erreurDe = (v: Record<string, unknown>): string | null => {
    try {
      appliquerFigure(v);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };
  check("figure sans niveau : refusée, en le disant", /Niveau obligatoire/.test(erreurDe({ level: null, kind: "figure" }) ?? ""));
  check("niveau inconnu : refusé", erreurDe({ level: "expert", kind: "figure" }) !== null);
  check("type inconnu : refusé", /Type inconnu/.test(erreurDe({ level: "debutant", kind: "autre" }) ?? ""));
  check("lien de vidéo illisible : refusé, et ne s'efface pas en silence",
        /lien de la vidéo/.test(erreurDe({ level: "debutant", kind: "figure", videoUrl: "javascript:x" }) ?? ""));
  const v: Record<string, unknown> = { level: "avance", kind: "", videoUrl: "  https://exemple.org/v  " };
  check("une figure complète passe", erreurDe(v) === null);
  check("type vide : figure", v.kind === "figure");
  check("lien nettoyé", v.videoUrl === "https://exemple.org/v");
  const sansLien: Record<string, unknown> = { level: "debutant", kind: "base", videoUrl: "   " };
  appliquerFigure(sansLien);
  check("lien d'espaces : vide", sansLien.videoUrl === null);
  // Le serveur n'est pas en mode strict : un texte trop long serait coupé en silence.
  check("nom trop long : refusé, avec la limite",
        new RegExp(`${LONGUEUR_NOM_MAX} caractères`).test(erreurDe({ level: "debutant", kind: "figure", name: "x".repeat(LONGUEUR_NOM_MAX + 1) }) ?? ""));
  check("nom à la limite : accepté", erreurDe({ level: "debutant", kind: "figure", name: "x".repeat(LONGUEUR_NOM_MAX) }) === null);
  const longueLien = "https://exemple.org/" + "a".repeat(LONGUEUR_LIEN_MAX);
  check("lien trop long : refusé, avec la limite",
        new RegExp(`${LONGUEUR_LIEN_MAX} caractères`).test(erreurDe({ level: "debutant", kind: "figure", videoUrl: longueLien }) ?? ""));
  const justeLien = "https://exemple.org/" + "a".repeat(LONGUEUR_LIEN_MAX - "https://exemple.org/".length);
  check("lien à la limite : accepté", erreurDe({ level: "debutant", kind: "figure", videoUrl: justeLien }) === null);
}

console.log("");
console.log("DICTIONNAIRE : CE QUE CHACUN VOIT");
{
  const f = (id: number, name: string, level: string, kind = "figure", sortOrder = 0): Figure => ({
    id, name, kind, level, description: null, imageUrl: null, videoUrl: null, sortOrder,
  });
  const tout: Figure[] = [
    f(1, "Diagonale", "debutant", "figure", 2),
    f(2, "Volte", "debutant", "figure", 1),
    f(3, "Soins", "debutant", "base", 0),
    f(4, "Pic", "intermediaire"),
    f(5, "Clef", "avance"),
    f(6, "Fantôme", "inconnu"),
  ];
  const vus = (lecteur: { niveau: unknown; estStaff: boolean }) => groupesPourLecteur(tout, lecteur).flatMap((g) => [...g.bases, ...g.figures].map((x) => x.name));
  check("un débutant ne reçoit que le niveau débutant", memes(vus({ niveau: "debutant", estStaff: false }), ["Soins", "Volte", "Diagonale"]));
  check("les figures d'un niveau supérieur n'apparaissent jamais, même fournies",
        !vus({ niveau: "debutant", estStaff: false }).some((n) => n === "Pic" || n === "Clef"));
  check("sans niveau : comme un débutant", memes(vus({ niveau: null, estStaff: false }), ["Soins", "Volte", "Diagonale"]));
  check("un intermédiaire reçoit deux niveaux", memes(vus({ niveau: "intermediaire", estStaff: false }), ["Soins", "Volte", "Diagonale", "Pic"]));
  check("un avancé reçoit les trois", memes(vus({ niveau: "avance", estStaff: false }), ["Soins", "Volte", "Diagonale", "Pic", "Clef"]));
  check("le staff reçoit les trois", memes(vus({ niveau: null, estStaff: true }), ["Soins", "Volte", "Diagonale", "Pic", "Clef"]));
  check("un niveau inconnu en base n'est montré à personne, staff compris", !vus({ niveau: "avance", estStaff: true }).includes("Fantôme"));
  const g = groupesPourLecteur(tout, { niveau: "debutant", estStaff: false })[0];
  check("bases et figures séparées, bases d'abord", memes(g.bases.map((x) => x.name), ["Soins"]) && memes(g.figures.map((x) => x.name), ["Volte", "Diagonale"]));
  check("un niveau sans entrée apparaît quand même, vide", groupesPourLecteur([], { niveau: "intermediaire", estStaff: false }).length === 2);
}

console.log("");
console.log("ADMIN : DECLARATIONS");
check("module « dictionnaire » déclaré", ALL_MODULES.some((m) => m.key === "dictionnaire"));
check("entrée de menu « Dictionnaire » dérivée du registre", RESOURCE_NAV.some((r) => r.key === "dictionnaire"));
// `lib/uploads.ts` porte `server-only` : on lit sa source plutôt que de l'importer.
check("catégorie d'envoi « dictionnaire » autorisée", /UPLOAD_CATEGORIES[\s\S]{0,400}"dictionnaire"/.test(readFileSync("lib/uploads.ts", "utf8")));
{
  const staff = getResource("staff");
  const champ = staff?.fields.find((x) => x.name === "niveau");
  check("fiche : champ « niveau » avec une option vide puis les trois niveaux",
        !!champ && champ.type === "select" && memes(champ.options?.map((o) => o.value), ["", "debutant", "intermediaire", "avance"]));
  check("fiche : colonne « Niveau » dans la liste", !!staff?.listColumns.some((c) => c.name === "niveau"));
  check("fiche : le niveau ne se pose pas par le glisser-déposer (pas de rang saisi)", !staff?.fields.some((x) => x.name === "sortOrder"));
  const dico = getResource("dictionnaire");
  const niveau = dico?.fields.find((x) => x.name === "level");
  // Une option vide en tête : sans elle le navigateur présélectionne « Débutant », qui ouvrirait à
  // TOUS une figure dont on aurait oublié de choisir le niveau. `required` refuse alors l'envoi.
  check("dictionnaire : niveau obligatoire, choix vide proposé en premier (rien de présélectionné)",
        !!niveau && niveau.required === true && memes(niveau.options?.map((o) => o.value), ["", "debutant", "intermediaire", "avance"]));
  check("dictionnaire : « Visible » coché d'office à la création", dico?.fields.find((x) => x.name === "isPublished")?.defaut === true);
  check("dictionnaire : trié par niveau puis rang", /FIELD\(level/.test(dico?.orderBy ?? ""));
}

console.log("");
console.log("ROLES DISCORD : REGLAGE");
const ID_D = "111111111111111111";
const ID_I = "222222222222222222";
const ID_A = "333333333333333333";
{
  const ok = lireRolesNiveaux(`debutant=${ID_D}, intermediaire=${ID_I},avance=${ID_A}`);
  check("trois rôles lus, sans problème", memes(ok.roles, { debutant: ID_D, intermediaire: ID_I, avance: ID_A }) && ok.problemes.length === 0);
  const accents = lireRolesNiveaux(`Débutant=${ID_D},INTERMÉDIAIRE=${ID_I},Avancé=${ID_A}`);
  check("accents et majuscules tolérés dans le nom du niveau", memes(accents.roles, { debutant: ID_D, intermediaire: ID_I, avance: ID_A }));
  check("vide ou absent : rien, et rien à signaler", lireRolesNiveaux("").problemes.length === 0 && lireRolesNiveaux(undefined).problemes.length === 0
        && Object.keys(lireRolesNiveaux("  ").roles).length === 0);
  const sansEgal = lireRolesNiveaux(`debutant ${ID_D}`);
  check("« = » manquant : signalé, rien lu", sansEgal.problemes.length === 1 && Object.keys(sansEgal.roles).length === 0);
  const mauvaisId = lireRolesNiveaux("debutant=12345,avance=" + ID_A);
  check("identifiant invalide : signalé, les autres gardés", mauvaisId.problemes.length === 1 && memes(mauvaisId.roles, { avance: ID_A }));
  const inconnu = lireRolesNiveaux(`expert=${ID_D}`);
  check("niveau inconnu : signalé", inconnu.problemes.length === 1 && Object.keys(inconnu.roles).length === 0);
  const deux = lireRolesNiveaux(`debutant=${ID_D},debutant=${ID_I}`);
  check("niveau déclaré deux fois : le premier gagne, signalé", deux.roles.debutant === ID_D && deux.problemes.length === 1);
  const memeRole = lireRolesNiveaux(`debutant=${ID_D},intermediaire=${ID_D}`);
  check("un même rôle pour deux niveaux : le second ignoré (donner l'un retirerait l'autre)",
        memeRole.roles.debutant === ID_D && memeRole.roles.intermediaire === undefined && memeRole.problemes.length === 1);
}

console.log("");
console.log("ROLES DISCORD : PLAN");
{
  const roles: RolesNiveaux = { debutant: ID_D, intermediaire: ID_I, avance: ID_A };
  check("intermédiaire : pose le sien, retire les deux autres", memes(planDesRoles("intermediaire", roles), { ajouter: ID_I, retirer: [ID_D, ID_A] }));
  check("débutant : retire les deux autres", memes(planDesRoles("debutant", roles), { ajouter: ID_D, retirer: [ID_I, ID_A] }));
  check("niveau inconnu : ne retire rien (« pas classée » n'est pas « à déclasser »)", memes(planDesRoles(null, roles), { ajouter: null, retirer: [] }));
  check("rôle de ce niveau non réglé : ne touche à rien", memes(planDesRoles("avance", { debutant: ID_D }), { ajouter: null, retirer: [] }));
  check("rôles partiels : ne retire que ceux qui existent", memes(planDesRoles("avance", { avance: ID_A, debutant: ID_D }), { ajouter: ID_A, retirer: [ID_D] }));
}

console.log("");
console.log("ROLES DISCORD : QUI SYNCHRONISER, ET QUOI DIRE");
{
  const fiche = { niveau: "intermediaire", active: true, discordUserId: "444444444444444444" };
  check("fiche active, reliée, classée : son niveau", niveauASynchroniser(fiche) === "intermediaire");
  check("fiche inactive : rien", niveauASynchroniser({ ...fiche, active: false }) === null);
  check("sans compte relié : rien", niveauASynchroniser({ ...fiche, discordUserId: null }) === null);
  check("compte mal formé : rien", niveauASynchroniser({ ...fiche, discordUserId: "../x" }) === null);
  // Sans niveau, `normaliserNiveau` rend null : on ne pose rien, on ne retire rien.
  check("sans niveau : rien (pas « débutant » d'office)", niveauASynchroniser({ ...fiche, niveau: null }) === null);
  check("niveau illisible : rien", niveauASynchroniser({ ...fiche, niveau: "expert" }) === null);

  check("le plus grave l'emporte", pireEtat(["ok", "echec", "permission", "absent"]) === "permission");
  check("configuration passe avant tout", pireEtat(["permission", "configuration", "echec"]) === "configuration");
  check("rien à signaler : « ok »", pireEtat([]) === "ok" && pireEtat(["ok", "ignore"]) === "ok");

  const sansPhrase = ETATS_A_SIGNALER.filter((e) => !AVERTISSEMENTS_ROLES[e]);
  check("chaque état d'échec a sa phrase", sansPhrase.length === 0, sansPhrase.join());
  check("« ok » et « ignore » n'en ont pas (rien à dire)", !("ok" in AVERTISSEMENTS_ROLES) && !("ignore" in AVERTISSEMENTS_ROLES));
  check("la phrase d'échec ne promet un réessai que par un geste qui existe",
        /Resynchroniser les rôles/.test(AVERTISSEMENTS_ROLES.echec) && /Resynchroniser les rôles/.test(AVERTISSEMENTS_ROLES.permission));
  check("un code d'adresse héritier d'un objet ne donne rien (?roles=constructor)", messageDe(AVERTISSEMENTS_ROLES, "constructor") === null);
  check("un code connu se traduit", messageDe(AVERTISSEMENTS_ROLES, "permission") === AVERTISSEMENTS_ROLES.permission);
}

async function appelsDiscord() {
  console.log("");
  console.log("ROLES DISCORD : APPELS");
  interface Appel { methode: string; url: string; headers: Record<string, string> }
  const fabrique = (reponses: Array<number | { statut: number; corps?: unknown } | Error>) => {
    const appels: Appel[] = [];
    const attentes: number[] = [];
    let i = 0;
    const dep: DependancesRoles = {
      fetch: (async (url: string, init?: RequestInit) => {
        appels.push({ methode: String(init?.method), url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
        const r = reponses[Math.min(i++, reponses.length - 1)];
        if (r instanceof Error) throw r;
        const { statut, corps } = typeof r === "number" ? { statut: r, corps: undefined } : r;
        return new Response(statut === 204 || corps === undefined ? null : JSON.stringify(corps), { status: statut });
      }) as typeof fetch,
      attendre: async (ms) => { attentes.push(ms); },
    };
    return { dep, appels, attentes };
  };
  const base = {
    discordUserId: "444444444444444444",
    niveau: "intermediaire" as const,
    roles: { debutant: ID_D, intermediaire: ID_I, avance: ID_A } as RolesNiveaux,
    serveur: "555555555555555555",
    token: "JETON-DE-TEST",
    env: { SITE_URL: "https://club.exemple.org", NODE_ENV: "production" } as Record<string, string | undefined>,
  };

  {
    const { dep, appels } = fabrique([204]);
    const r = await synchroniserRoleDeNiveau(base, dep);
    check("succès : « ok »", r.etat === "ok");
    check("trois appels : poser le nouveau, puis retirer les deux autres", appels.length === 3 && appels[0].methode === "PUT" && appels[1].methode === "DELETE" && appels[2].methode === "DELETE");
    check("le nouveau rôle d'abord (un échec laisse un rôle de trop, jamais aucun)", appels[0].url.endsWith(`/roles/${ID_I}`));
    check("les deux autres retirés", appels.slice(1).map((a) => a.url.split("/").pop()).sort().join() === [ID_D, ID_A].sort().join());
    check("URL : serveur puis compte puis rôle", appels[0].url === `https://discord.com/api/v10/guilds/${base.serveur}/members/${base.discordUserId}/roles/${ID_I}`);
    check("jeton du bot et User-Agent exigé par Discord", appels[0].headers.Authorization === "Bot JETON-DE-TEST" && /^DiscordBot \(https:\/\/club\.exemple\.org, /.test(appels[0].headers["User-Agent"]));
    check("motif pour le journal d'audit de Discord", !!appels[0].headers["X-Audit-Log-Reason"]);
    check("le jeton n'est jamais dans le rapport", !JSON.stringify(r).includes("JETON-DE-TEST"));
  }
  {
    const { dep, appels } = fabrique([{ statut: 403, corps: { code: 50013, message: "Missing Permissions" } }]);
    const r = await synchroniserRoleDeNiveau(base, dep);
    check("403 : « permission »", r.etat === "permission");
    check("403 sur la pose : rien n'est retiré", appels.length === 1);
    check("le message de Discord est gardé pour le journal", r.details.some((d) => /Missing Permissions/.test(d)));
  }
  {
    const { dep } = fabrique([{ statut: 404, corps: { code: 10007, message: "Unknown Member" } }]);
    const r = await synchroniserRoleDeNiveau(base, dep);
    check("404 « membre inconnu » : « absent »", r.etat === "absent");
  }
  {
    const { dep } = fabrique([{ statut: 404, corps: { code: 10011, message: "Unknown Role" } }]);
    const r = await synchroniserRoleDeNiveau(base, dep);
    check("404 « rôle inconnu » : « configuration »", r.etat === "configuration");
  }
  {
    const { dep, appels, attentes } = fabrique([{ statut: 429, corps: { retry_after: 0.5 } }, 204]);
    const r = await synchroniserRoleDeNiveau(base, dep);
    check("429 court : on attend une fois puis ça passe", r.etat === "ok" && attentes[0] === 500 && appels.length === 4);
  }
  {
    const { dep, appels, attentes } = fabrique([{ statut: 429, corps: { retry_after: 30 } }]);
    const r = await synchroniserRoleDeNiveau(base, dep);
    check("429 long : on n'attend pas, on le dit", r.etat === "echec" && attentes.length === 0 && appels.length === 1);
  }
  {
    const { dep } = fabrique([new Error("réseau coupé")]);
    const r = await synchroniserRoleDeNiveau(base, dep);
    check("réseau coupé : « echec », sans lever", r.etat === "echec" && r.details.some((d) => /réseau coupé/.test(d)));
  }
  {
    // Un jeton collé sur deux lignes : la requête échoue, et l'exception CITE le jeton.
    const jeton = "SECRET-AVANT\nSECRET-APRES";
    const { dep } = fabrique([new TypeError(`Headers.append: "Bot ${jeton}" is an invalid header value.`)]);
    const r = await synchroniserRoleDeNiveau({ ...base, token: jeton }, dep);
    check("une exception qui cite le jeton n'est jamais rapportée en clair", r.etat === "echec" && !JSON.stringify(r).includes("SECRET-AVANT") && !JSON.stringify(r).includes("SECRET-APRES") && r.details.some((d) => d.includes("***")));
  }
  {
    const { dep, appels } = fabrique([204, { statut: 403, corps: { code: 50013 } }, 204]);
    const r = await synchroniserRoleDeNiveau(base, dep);
    check("un retrait refusé n'arrête pas l'autre, et le refus est rapporté", r.etat === "permission" && appels.length === 3);
  }
  {
    // Une exception (délai dépassé, réseau coupé) sur un retrait n'arrête pas le suivant.
    const { dep, appels } = fabrique([204, new Error("délai dépassé"), 204]);
    const r = await synchroniserRoleDeNiveau(base, dep);
    check("exception sur un retrait : l'autre retrait est quand même tenté", appels.length === 3 && appels[2].methode === "DELETE");
    check("…et l'échec est rapporté, sans lever", r.etat === "echec" && r.details.some((d) => /délai dépassé/.test(d)));
  }
  {
    const { dep, appels } = fabrique([new Error("réseau coupé"), 204]);
    const r = await synchroniserRoleDeNiveau(base, dep);
    check("exception sur la pose : rien n'est retiré", r.etat === "echec" && appels.length === 1);
  }
  {
    const { dep } = fabrique([{ statut: 401, corps: { code: 0, message: "401: Unauthorized" } }]);
    check("401 (jeton refusé) : « configuration », pas un échec à retenter", (await synchroniserRoleDeNiveau(base, dep)).etat === "configuration");
  }
  {
    const { dep } = fabrique([{ statut: 404, corps: { code: 10004, message: "Unknown Guild" } }]);
    check("404 « serveur inconnu » : « configuration » (DISCORD_GUILD_ID faux)", (await synchroniserRoleDeNiveau(base, dep)).etat === "configuration");
  }
  {
    const { dep } = fabrique([{ statut: 404, corps: { code: 10013, message: "Unknown User" } }]);
    check("404 « utilisateur inconnu » : « absent »", (await synchroniserRoleDeNiveau(base, dep)).etat === "absent");
  }
  {
    const { dep } = fabrique([{ statut: 500 }]);
    check("500 : « echec »", (await synchroniserRoleDeNiveau(base, dep)).etat === "echec");
  }
  {
    const { dep } = fabrique([{ statut: 404 }]);
    check("404 sans code : « echec », pas « absent » (on ne devine pas)", (await synchroniserRoleDeNiveau(base, dep)).etat === "echec");
  }
  {
    // Retirer les rôles de niveau à l'ancien compte d'une fiche.
    const { dep, appels } = fabrique([204]);
    const r = await retirerRolesDeNiveau({ discordUserId: base.discordUserId, roles: base.roles, serveur: base.serveur, token: base.token, env: base.env }, dep);
    check("ancien compte : les trois rôles retirés, aucun posé", r.etat === "ok" && appels.length === 3 && appels.every((a) => a.methode === "DELETE"));
    check("ancien compte : exactement les trois rôles de niveau",
          appels.map((a) => a.url.split("/").pop()).sort().join() === [ID_D, ID_I, ID_A].sort().join());
  }
  {
    const { dep, appels } = fabrique([new Error("réseau"), 204, 204]);
    const r = await retirerRolesDeNiveau({ discordUserId: base.discordUserId, roles: base.roles, serveur: base.serveur, token: base.token }, dep);
    check("ancien compte : un échec n'arrête pas les retraits suivants", r.etat === "echec" && appels.length === 3);
  }
  {
    const { dep, appels } = fabrique([204]);
    const sansCompte = await retirerRolesDeNiveau({ discordUserId: null, roles: base.roles, serveur: base.serveur, token: base.token }, dep);
    const sansReglage = await retirerRolesDeNiveau({ discordUserId: base.discordUserId, roles: {}, serveur: base.serveur, token: base.token }, dep);
    const sansJeton = await retirerRolesDeNiveau({ discordUserId: base.discordUserId, roles: base.roles, serveur: base.serveur, token: undefined }, dep);
    check("retrait sans compte ou sans réglage : « ignore », rien appelé", sansCompte.etat === "ignore" && sansReglage.etat === "ignore" && appels.length === 0);
    check("retrait sans jeton : « configuration »", sansJeton.etat === "configuration" && appels.length === 0);
  }
  {
    const { dep, appels } = fabrique([204]);
    check("rôles non réglés : « ignore », rien appelé", (await synchroniserRoleDeNiveau({ ...base, roles: {} }, dep)).etat === "ignore" && appels.length === 0);
    check("niveau non attribué : « ignore »", (await synchroniserRoleDeNiveau({ ...base, niveau: null }, dep)).etat === "ignore" && appels.length === 0);
    check("fiche sans compte relié : « ignore »", (await synchroniserRoleDeNiveau({ ...base, discordUserId: null }, dep)).etat === "ignore" && appels.length === 0);
    check("compte mal formé : « ignore », jamais dans une URL", (await synchroniserRoleDeNiveau({ ...base, discordUserId: "../../x" }, dep)).etat === "ignore" && appels.length === 0);
    check("jeton absent : « configuration »", (await synchroniserRoleDeNiveau({ ...base, token: undefined }, dep)).etat === "configuration" && appels.length === 0);
    check("serveur absent ou mal formé : « configuration »", (await synchroniserRoleDeNiveau({ ...base, serveur: "abc" }, dep)).etat === "configuration" && appels.length === 0);
    check("rôle de ce niveau non réglé : « configuration »", (await synchroniserRoleDeNiveau({ ...base, roles: { debutant: ID_D } }, dep)).etat === "configuration" && appels.length === 0);
  }
}

appelsDiscord().then(() => {
  console.log("");
  console.log(ko === 0 ? "=> TOUT PASSE" : `=> ${ko} ECHEC(S)`);
  process.exit(ko === 0 ? 0 : 1);
});
