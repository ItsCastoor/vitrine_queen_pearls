"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { maintenantIci } from "@/lib/dates";
import { activitesDeLaSemaine, semaineDemandee } from "@/lib/presences/core";
import { annoncer, retirer } from "@/lib/presences/queries";
import { getWeek } from "@/lib/schedule/queries";
import type { Occurrence } from "@/lib/schedule/core";
import { INFOS_PRIVEES, lireInfosPrivees } from "@/lib/membre/infos";
import {
  effacerRefus,
  enregistrerInfosPrivees,
  proposerDescription,
  retirerProposition,
} from "@/lib/membre/queries";
import {
  basculePermise,
  libelleActivite,
  lireIntention,
  refusDeBascule,
  validerDescription,
} from "@/lib/membre/regles";
import { exigerMembre, fermerSessionMembre } from "@/lib/membre/session";

/**
 * Actions de l'espace membre.
 *
 * Une Server Action se joint par un POST direct, sans la page qui la montre : ses
 * arguments ne garantissent RIEN (doc locale : 01-getting-started/07-mutating-data.md).
 * Chacune redemande donc le membre (`exigerMembre`), et n'agit que sur SA fiche et
 * SES présences : le compte Discord vient de la session, jamais du formulaire, et
 * l'activité reçue est revérifiée contre le programme de la semaine.
 *
 * Un refus de formulaire repart à l'écran (`useActionState`) AVEC la saisie, et le
 * formulaire se remonte dessus (`essai` lui sert de clé). Indispensable : React 19
 * remet un formulaire à zéro à la fin de CHAQUE action, refus compris — les champs
 * revenaient à leur valeur d'origine, et un menu sur sa première option, que
 * l'envoi suivant enregistrait sans que personne l'ait choisie (constaté en revue).
 * Un succès repart sur une adresse propre, avec un CODE que la page traduit — sauf
 * les présences, qui se changent SUR PLACE (voir `changerPresence`).
 */

export type EtatFormulaire = {
  erreur: string | null;
  /** Ce qui avait été saisi, pour le rendre tel quel après un refus. */
  saisie?: Record<string, string>;
  /** Compte les refus : clé du formulaire, qui se remonte sur la saisie. */
  essai: number;
};

function texte(formData: FormData, cle: string): string {
  const v = formData.get(cle);
  return typeof v === "string" ? v : "";
}

function refus(precedent: EtatFormulaire, erreur: string, formData: FormData, champs: readonly string[]): EtatFormulaire {
  return {
    erreur,
    // L'envoi d'un formulaire change chaque fin de ligne en CRLF : rendue telle
    // quelle, la saisie faisait compter au compteur un caractère de trop par ligne.
    saisie: Object.fromEntries(champs.map((c) => [c, texte(formData, c).replace(/\r\n?/g, "\n")])),
    essai: (precedent?.essai ?? 0) + 1,
  };
}

function idDe(brut: unknown): number | null {
  const n = Number(brut);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/* ─── Présences ─────────────────────────────────────────────────────────── */

/** Ce que rend `changerPresence` au bouton qui l'a envoyée : un message, dit SUR PLACE. */
export type EtatPresence = {
  ton: "ok" | "erreur" | null;
  message: string | null;
  /**
   * L'activité n'est plus au programme et la page n'a PAS été redessinée : le bouton
   * se retire (il ne mènerait qu'au même refus), le message reste et dit de recharger.
   */
  perimee?: boolean;
};

/**
 * S'annoncer à une activité de la semaine (`intention=venir`), ou retirer sa
 * présence (`intention=retirer`).
 *
 * Le bouton envoie ce que la personne VEUT, jamais « l'inverse de ce qui est
 * affiché » : deux clics rapprochés, ou un vieil onglet, écrivent deux fois la même
 * chose au lieu de s'annuler l'un l'autre. Annoncer deux fois est sans effet (index
 * unique), retirer deux fois aussi ; le message le dit.
 *
 * SUR PLACE, sans redirection : on coche au moins deux activités par semaine, et une
 * redirection ramenait la page en haut à chaque clic. L'action renvoie son message au
 * bouton (`useActionState`), et `revalidatePath` fait redessiner la page dans la même
 * réponse — compteur et boutons à jour, sans navigation. Aucun texte ne passe par
 * l'adresse.
 *
 * Un refus ne se tait jamais (AGENTS.md). Le message vit dans le bouton qui l'a
 * envoyé : la page ne se redessine sur un refus que si ce bouton y reste — voir
 * plus bas.
 *
 * Le programme se lit en STRICT : le repli tolérant de l'emploi du temps
 * présenterait une semaine sans activité ou sans ses annulations, et l'on
 * accepterait une séance annulée. Base injoignable = refus dit, rien d'écrit.
 */
export async function changerPresence(_: EtatPresence, formData: FormData): Promise<EtatPresence> {
  const m = await exigerMembre();
  const maintenant = maintenantIci();
  const refuse = (message: string): EtatPresence => ({ ton: "erreur", message });

  const intention = lireIntention(formData.get("intention"));
  if (!intention) return refuse("La demande n'a pas été comprise : rien n'a été enregistré. Recharge la page et réessaie.");

  // La semaine reçue ne sert qu'à LIRE un programme, bornée comme tout `?semaine=` :
  // l'activité demandée doit y figurer, sinon c'est un refus.
  const lundi = semaineDemandee(formData.get("semaine"), maintenant.date);
  let activites: Occurrence[] | null = null;
  try {
    activites = activitesDeLaSemaine(await getWeek(lundi, true));
  } catch (e) {
    console.error("[espace] programme illisible, presence non changee :", e);
  }
  if (!activites) {
    return refuse("Le programme de la semaine n'a pas pu être lu : rien n'a été enregistré. Réessaie dans un instant.");
  }

  const bascule = basculePermise(activites, formData.get("cle"), maintenant);
  if (!bascule.ok) {
    // Commencée : la page redessinée la montre verrouillée, et `BoutonPresence`, qui
    // rend aussi l'état verrouillé, garde ce message — il rendait autrefois la main à
    // un autre composant, et le refus disparaissait sous un « ✓ Tu étais là ».
    // Disparue : PAS de redessin, le bouton serait parti avec son message.
    const r = refusDeBascule(bascule.code);
    if (r.redessiner) revalidatePath("/espace");
    return { ton: "erreur", message: r.message, perimee: r.perimee };
  }
  const activite = bascule.activite;
  const nom = libelleActivite(activite);

  let change: boolean | null = null;
  try {
    change =
      intention === "venir"
        ? await annoncer({ discordUserId: m.discordUserId, discordUsername: m.pseudo }, activite)
        : await retirer(m.discordUserId, activite.key);
  } catch (e) {
    console.error("[espace] presence non enregistree :", e);
  }
  if (change === null) {
    return refuse(`Le changement pour ${nom} n'a pas pu être enregistré. Réessaie dans un instant.`);
  }

  revalidatePath("/espace");
  revalidatePath("/espace/graphiques");
  if (intention === "venir") {
    return { ton: "ok", message: change ? `C'est noté : tu viens à ${nom}.` : `C'était déjà noté : tu viens à ${nom}.` };
  }
  return {
    ton: "ok",
    message: change ? `C'est noté : tu ne viens plus à ${nom}.` : `Ta présence à ${nom} était déjà retirée.`,
  };
}

/* ─── Profil ─────────────────────────────────────────────────────────────── */

export async function proposerMaDescription(precedent: EtatFormulaire, formData: FormData): Promise<EtatFormulaire> {
  const m = await exigerMembre();
  const valide = validerDescription(formData.get("description"), m.description);
  if (!valide.ok) return refus(precedent, valide.erreur, formData, ["description"]);
  // La fiche a changé de compte entre-temps : `exigerMembre`, sur la page, le dira.
  if (!(await proposerDescription(m.ficheId, m.discordUserId, valide.valeur))) redirect("/espace/profil");
  redirect("/espace/profil?ok=proposee");
}

export async function retirerMaProposition(formData: FormData): Promise<void> {
  const m = await exigerMembre();
  const id = idDe(formData.get("id"));
  // Rien de retiré (déjà retirée, publiée, refusée, ou remplacée ailleurs) : le
  // dire, plutôt qu'annoncer un retrait qui n'a pas eu lieu.
  const fait = id ? await retirerProposition(m.ficheId, m.discordUserId, id) : false;
  redirect(fait ? "/espace/profil?ok=proposition-retiree" : "/espace/profil?erreur=deja-traitee");
}

/** Le refus a été lu : il disparaît, le texte publié (s'il y en a un) reste. */
export async function effacerMonRefus(formData: FormData): Promise<void> {
  const m = await exigerMembre();
  const id = idDe(formData.get("id"));
  const fait = id ? await effacerRefus(m.ficheId, m.discordUserId, id) : false;
  redirect(fait ? "/espace/profil?ok=refus-efface" : "/espace/profil?erreur=deja-traitee");
}

export async function enregistrerMesInfos(precedent: EtatFormulaire, formData: FormData): Promise<EtatFormulaire> {
  const m = await exigerMembre();
  const lues = lireInfosPrivees((cle) => formData.get(cle));
  if (!lues.ok) return refus(precedent, lues.erreur, formData, INFOS_PRIVEES.map((c) => c.cle));
  if (!(await enregistrerInfosPrivees(m.ficheId, m.discordUserId, lues.valeur))) redirect("/espace/profil?vue=infos");
  redirect("/espace/profil?vue=infos&ok=infos");
}

export async function seDeconnecter(): Promise<void> {
  await fermerSessionMembre();
  redirect("/");
}
