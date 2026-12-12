"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/permissions";
import { requireAdmin } from "@/lib/auth/session";
import { aujourdHuiIci, estDateISO } from "@/lib/dates";
import { estIdDiscord } from "@/lib/discord/ids";
import { publierDiplome } from "@/lib/discord/diplomes-env";
import { appliquerRoleDeNiveau } from "@/lib/discord/niveaux-env";
import { niveauASynchroniser } from "@/lib/discord/niveaux";
import { dessinerDiplome } from "@/lib/examens/diplome";
import { nomImprimable } from "@/lib/examens/diplome-modele";
import { lireNoteManuelle, lireResultat, niveauAPasser } from "@/lib/examens/core";
import {
  confirmerEnvoiDiplome,
  creerExamen,
  enregistrerExamen,
  examenComplet,
  ficheExamen,
  rendreEnvoiDiplome,
  reserverEnvoiDiplome,
  rouvrirExamen,
  supprimerExamen,
  type IssueEnregistrement,
  type SaisieExamen,
} from "@/lib/examens/queries";
import { DATE_EXAMEN_MIN, lireNotes, refusAvecSaisie, type EtatExamen } from "@/lib/examens/saisie";
import { grillePourNiveau } from "@/lib/examens/grille";
import { estNiveau, type NiveauId } from "@/lib/niveaux";

/**
 * Les gestes de l'administration sur les examens de niveau.
 *
 * Gardées par le module « examens » et revérifiées dans CHAQUE action : une Server Action se joint
 * par un POST direct, sans passer par la page. Tout ce qui vient du formulaire est relu ici ; la note,
 * elle, n'est JAMAIS reçue : le serveur la recalcule d'après les appréciations (voir `queries.ts`).
 *
 * Un refus n'est jamais silencieux : il repart dans l'URL en CODE (`?erreur=…`), que la page traduit
 * par `messageDe` (`lib/examens/messages.ts`). Un succès repart sur une URL propre (`?ok=…`), sans
 * l'`erreur=` d'un refus précédent.
 */

const LISTE = "/admin/examens";

function idDe(brut: FormDataEntryValue | null): number | null {
  const n = Number(brut);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Une ligne de texte : sans retour à la ligne ni caractère de contrôle, bornée à la colonne (191). */
function ligneDe(brut: FormDataEntryValue | null): string | null {
  if (typeof brut !== "string") return null;
  const ligne = brut.replace(/[\p{Cc}\u2028\u2029]/gu, " ").replace(/\s+/g, " ").trim();
  return ligne ? Array.from(ligne).slice(0, 191).join("") : null;
}

/** Un texte libre (les observations) : les retours à la ligne restent, 5000 caractères au plus. */
function texteDe(brut: FormDataEntryValue | null): string | null {
  if (typeof brut !== "string") return null;
  const texte = brut
    .replace(/\r\n?/g, "\n")
    .replace(/[\p{Cc}\u2028\u2029]/gu, (c) => (c === "\n" ? c : " "))
    .trim();
  return texte ? Array.from(texte).slice(0, 5000).join("") : null;
}

type Page = string;

function refuser(page: Page, code: string): never {
  redirect(`${page}?erreur=${code}`);
}

type Date_ = { ok: true; date: string } | { ok: false; code: "date" | "date-future" };

function lireDate(brut: FormDataEntryValue | null): Date_ {
  if (!estDateISO(brut) || brut < DATE_EXAMEN_MIN) return { ok: false, code: "date" };
  if (brut > aujourdHuiIci()) return { ok: false, code: "date-future" };
  return { ok: true, date: brut };
}

/** Une panne de base : journalisée, dite, et rien n'a été enregistré. */
function panne(nom: string, err: unknown, page: Page): never {
  console.error(`[examens] ${nom}`, err);
  refuser(page, "base");
}

function revalider(id?: number): void {
  revalidatePath(LISTE);
  if (id) revalidatePath(`${LISTE}/${id}`);
}

/**
 * Ce que le document envoie, relu : l'en-tête, les appréciations par numéro de ligne, les observations, le
 * résultat final. Un refus ici tombe AVANT toute écriture et revient comme un état avec la saisie.
 * La note n'est jamais lue : le serveur la recalcule d'après les appréciations.
 */
function lireSaisie(formData: FormData): { ok: true; saisie: SaisieExamen } | { ok: false; code: string } {
  const date = lireDate(formData.get("date"));
  if (!date.ok) return { ok: false, code: date.code };
  const note = lireNoteManuelle(formData.get("note-manuelle"));
  if (!note.ok) return { ok: false, code: "note" };

  // Un résultat envoyé mais inconnu est refusé, pas pris pour « en cours » : sinon une valeur
  // trafiquée ferait croire un examen validé simplement enregistré.
  const brutResultat = formData.get("resultat");
  const resultat = lireResultat(brutResultat);
  if (typeof brutResultat === "string" && brutResultat !== "" && resultat === null) return { ok: false, code: "resultat" };

  return {
    ok: true,
    saisie: {
      examDate: date.date,
      evaluator: ligneDe(formData.get("evaluatrice")),
      horse: ligneDe(formData.get("cheval")),
      place: ligneDe(formData.get("lieu")),
      observations: texteDe(formData.get("observations")),
      manualNoteTenths: note.dixiemes,
      notes: lireNotes(formData),
      resultat,
    },
  };
}

/**
 * Le niveau de la fiche vient de monter (« validé » posé à l'instant) : le rôle Discord suit, APRÈS
 * l'enregistrement et sans le défaire — un échec de Discord se dit (`roles=`), l'examen reste validé.
 */
async function apresValidation(page: Page, issue: Extract<IssueEnregistrement, { ok: true }>): Promise<never> {
  revalidatePath("/admin/staff");
  const niveau = niveauASynchroniser({ niveau: issue.niveau, active: issue.ficheActive, discordUserId: issue.compte });
  let avertissement = "";
  if (niveau) {
    const r = await appliquerRoleDeNiveau(issue.compte, niveau);
    if (r.etat !== "ok" && r.etat !== "ignore") avertissement = `&roles=${r.etat}`;
  }
  redirect(`${page}?ok=valide${avertissement}`);
}

/**
 * Ouvre l'examen ET l'enregistre d'un seul geste : la page « Nouvel examen » est le document du club,
 * qu'on remplit d'un bout à l'autre. Les refus qui tombent AVANT toute écriture reviennent comme un ÉTAT,
 * avec la saisie (voir `lib/examens/saisie.ts`) : une redirection remonterait la page et ferait perdre ce
 * qui était coché. Un résultat refusé APRÈS l'écriture (« incomplet », « note-insuffisante ») redirige
 * vers l'examen, qui existe alors avec toutes ses cases.
 */
export async function creerUnExamen(etat: EtatExamen, formData: FormData): Promise<EtatExamen> {
  await requireAdmin();
  await requirePermission("examens");
  const refus = (code: string) => refusAvecSaisie(etat, code, formData);

  const staffId = idDe(formData.get("fiche"));
  if (!staffId) return refus("fiche");

  let fiche;
  try {
    fiche = await ficheExamen(staffId);
  } catch (err) {
    console.error("[examens] fiche illisible", err);
    return refus("base");
  }
  if (!fiche || !fiche.active) return refus("fiche");

  // Le niveau examiné : celui dont la page AFFICHAIT la grille (`niveau-affiche`) — les `note-<numéro>`
  // désignent les lignes de CETTE grille, donc c'est elle qu'il faut photographier, même si le niveau de la
  // fiche a changé entre-temps ou si le menu « Niveau » du navigateur ne dit plus la même chose (formulaire
  // restauré par le navigateur sans événement). À défaut de `niveau-affiche` (envoi direct), le niveau
  // choisi, puis celui que la fiche doit passer. Un niveau inconnu est refusé, pas ramené à un autre.
  const saisi = formData.get("niveau");
  if (saisi !== null && saisi !== "" && !estNiveau(saisi)) return refus("niveau");
  const affiche = formData.get("niveau-affiche");
  if (affiche !== null && affiche !== "" && !estNiveau(affiche)) return refus("niveau");
  const level: NiveauId = estNiveau(affiche) ? affiche : estNiveau(saisi) ? saisi : niveauAPasser(fiche.niveau);

  const lu = lireSaisie(formData);
  if (!lu.ok) return refus(lu.code);
  const avecGrille = formData.get("sans-grille") !== "oui";
  // Pas de grille pour ce niveau (le club ne l'a pas encore fournie) : refusé AVANT d'écrire, en le disant.
  if (avecGrille && grillePourNiveau(level) === null) return refus("grille-absente");

  let issue;
  try {
    issue = await creerExamen({ staffId, level, withGrid: avecGrille, saisie: lu.saisie });
  } catch (err) {
    console.error("[examens] création", err);
    return refus("base");
  }
  if (!issue.ok && (issue.motif === "fiche" || issue.motif === "grille-absente")) return refus(issue.motif);

  // L'examen existe, avec toutes ses cases : on repart sur sa page.
  const page = `${LISTE}/${issue.id}`;
  revalider(issue.id);
  if (!issue.ok) refuser(page, issue.motif);
  if (issue.valideMaintenant) return apresValidation(page, issue);
  redirect(`${page}?ok=${avecGrille ? "cree" : "cree-sans-grille"}`);
}

export async function enregistrerUnExamen(etat: EtatExamen, formData: FormData): Promise<EtatExamen> {
  await requireAdmin();
  await requirePermission("examens");

  const id = idDe(formData.get("id"));
  if (!id) refuser(LISTE, "introuvable");
  const page = `${LISTE}/${id}`;
  const refus = (code: string) => refusAvecSaisie(etat, code, formData);

  const lu = lireSaisie(formData);
  if (!lu.ok) return refus(lu.code);

  let issue;
  try {
    issue = await enregistrerExamen(id, lu.saisie);
  } catch (err) {
    console.error("[examens] enregistrement", err);
    return refus("base");
  }

  revalider(id);
  // Ici l'écriture a eu lieu (ou la page doit être relue : examen supprimé, verrouillé) : on redirige,
  // la page se relit sur la base.
  if (!issue.ok) {
    if (issue.motif === "introuvable") refuser(LISTE, "introuvable");
    refuser(page, issue.motif);
  }
  if (!issue.valideMaintenant) redirect(`${page}?ok=enregistre`);
  return apresValidation(page, issue);
}

export async function rouvrirUnExamen(formData: FormData): Promise<void> {
  await requireAdmin();
  await requirePermission("examens");
  const id = idDe(formData.get("id"));
  if (!id) refuser(LISTE, "introuvable");
  const page = `${LISTE}/${id}`;

  let issue;
  try {
    issue = await rouvrirExamen(id);
  } catch (err) {
    panne("réouverture", err, page);
  }
  revalider(id);
  if (!issue.ok) refuser(issue.motif === "introuvable" ? LISTE : page, issue.motif);
  redirect(`${page}?ok=rouvert`);
}

export async function supprimerUnExamen(formData: FormData): Promise<void> {
  await requireAdmin();
  await requirePermission("examens");
  const id = idDe(formData.get("id"));
  if (!id) refuser(LISTE, "introuvable");

  let issue;
  try {
    issue = await supprimerExamen(id);
  } catch (err) {
    panne("suppression", err, `${LISTE}/${id}`);
  }
  revalider(id);
  if (!issue.ok) refuser(issue.motif === "introuvable" ? LISTE : `${LISTE}/${id}`, issue.motif);
  redirect(LISTE);
}

/**
 * Envoie le diplôme dans le salon, avec la mention de la membre. Un SEUL envoi par geste explicite :
 * le diplôme ne part jamais tout seul à la validation (on relit avant), et un second envoi demande
 * de cocher « Renvoyer ».
 *
 * L'ordre compte : on DESSINE d'abord (un échec n'a rien changé), puis on RÉSERVE l'envoi sous verrou
 * (`reserverEnvoiDiplome` : deux sessions ne postent pas deux diplômes), puis on poste, puis on confirme
 * — ou on rend la réservation si Discord n'a rien posté qui vaille.
 */
export async function envoyerUnDiplome(formData: FormData): Promise<void> {
  await requireAdmin();
  await requirePermission("examens");
  const id = idDe(formData.get("id"));
  if (!id) refuser(LISTE, "introuvable");
  const page = `${LISTE}/${id}`;

  let examen;
  try {
    examen = await examenComplet(id);
  } catch (err) {
    panne("lecture avant envoi", err, page);
  }
  if (!examen) refuser(LISTE, "introuvable");
  if (!examen.validatedAt) refuser(page, "non-valide");
  const compte = examen.fiche.discordUserId;
  if (!estIdDiscord(compte)) refuser(page, "sans-compte");
  // Un diplôme sans nom ne part jamais : le nom d'une fiche en cyrillique ou en emojis seuls ne
  // s'imprime pas, et le salon recevrait un diplôme blanc, avec la mention.
  if (nomImprimable(examen.fiche.nom) === "") refuser(page, "nom-imprimable");

  let png;
  try {
    png = await dessinerDiplome({ niveau: examen.level, nom: examen.fiche.nom, dateExamen: examen.examDate });
  } catch (err) {
    console.error("[diplomes] dessin impossible", err);
    refuser(page, "diplome-image");
  }

  let reservation;
  try {
    reservation = await reserverEnvoiDiplome(id, formData.get("renvoi") === "oui");
  } catch (err) {
    panne("réservation de l'envoi", err, page);
  }
  if (!reservation.ok) refuser(reservation.motif === "introuvable" ? LISTE : page, reservation.motif);

  const r = await publierDiplome({ mentionId: compte, niveau: examen.level, dateExamen: examen.examDate, png });
  if (r.etat === "ok" || r.etat === "ok-sans-mention") {
    try {
      await confirmerEnvoiDiplome(id, r.messageId);
    } catch (err) {
      // Le diplôme EST dans le salon et l'examen est déjà marqué envoyé (la réservation) : seul
      // l'identifiant du message manque. On le journalise.
      console.error("[diplomes] envoi réussi, identifiant du message non enregistré", err);
    }
    revalider(id);
    redirect(`${page}?ok=${r.etat === "ok" ? "diplome" : "diplome-sans-mention"}`);
  }
  const rendue = await rendreEnvoiDiplome(id, reservation.precedent);
  revalider(id);
  // La réservation n'a pas pu être rendue : l'examen reste marqué « envoyé » alors que rien n'est parti.
  // Le dire, plutôt qu'une phrase qui affirme le contraire juste au-dessus d'un « Diplôme envoyé ».
  if (!rendue) refuser(page, "diplome-etat");
  const CODE: Record<string, string> = {
    configuration: "diplome-configuration",
    permission: "diplome-permission",
    "sans-fichier": "diplome-sans-fichier",
    echec: "diplome-echec",
  };
  refuser(page, CODE[r.etat] ?? "diplome-echec");
}
