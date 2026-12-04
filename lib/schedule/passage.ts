/**
 * Le verdict d'UN passage de la tâche planifiée des rappels.
 *
 * Module PUR : il lit la réponse de `/api/cron/rappels` (statut HTTP et corps), sans
 * réseau ni environnement. La route répond 200 même quand un envoi a échoué (voir
 * son rapport) : une tâche « au vert » ne veut donc pas dire rappel posté. C'est ici
 * qu'on décide ce qui doit rendre le passage ROUGE, pour que l'échec se voie dans le
 * planificateur au lieu de se découvrir en constatant qu'un salon est resté muet.
 *
 * Ne rend jamais rouge : `dus: 0` (rien à rappeler à cette heure — le cas normal de
 * presque tous les passages d'une tâche lancée toutes les dix minutes), `deja-reserve` (un autre passage a pris le
 * rappel : c'est l'unicité en base qui fait son travail) et `essai` (à blanc).
 */

/** Les états du rapport qui signalent un rappel NON parti, ou parti à moitié. */
const ETATS_EN_ECHEC = new Set([
  "echec",
  "echec-reservation",
  "envoye-sans-encadre",
  "envoye-sans-mention",
]);

export interface Verdict {
  /** Vrai : le passage doit sortir en erreur. */
  echec: boolean;
  /** Les lignes à écrire dans le journal de la tâche, une idée par ligne. */
  lignes: string[];
}

interface LigneDuRapport {
  titre?: unknown;
  mention?: unknown;
  etat?: unknown;
  detail?: unknown;
  reactions?: { echecs?: unknown };
}

function texte(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/**
 * @param statut  le code HTTP de la réponse
 * @param corps   le JSON de la réponse, ou `null` s'il n'était pas lisible
 */
export function verdictDuPassage(statut: number, corps: unknown): Verdict {
  const o = (corps && typeof corps === "object" ? corps : {}) as {
    erreur?: unknown;
    dus?: unknown;
    envoyes?: unknown;
    essai?: unknown;
    rapport?: unknown;
  };

  if (statut < 200 || statut >= 300) {
    const cause = texte(o.erreur);
    const aide =
      statut === 401
        ? " (CRON_SECRET absent ou différent de celui du site)"
        : statut === 503
          ? " (rien n'a été posté ni réservé : le prochain passage réessaiera)"
          : "";
    return {
      echec: true,
      lignes: [`HTTP ${statut}${cause ? ` — ${cause}` : ""}${aide}`],
    };
  }

  // Un 200 sans le corps attendu : une page d'un autre service (redirection,
  // maintenance) répond 200 aussi. Ce n'est pas la route.
  if (typeof o.dus !== "number") {
    return {
      echec: true,
      lignes: ["Réponse 200 mais sans le rapport attendu : ce n'est pas la route des rappels."],
    };
  }

  const essai = o.essai === true;
  const lignes: string[] = [
    `${o.dus} rappel(s) dû(s), ${typeof o.envoyes === "number" ? o.envoyes : 0} envoyé(s)${essai ? " — à BLANC, rien n'est posté" : ""}.`,
  ];
  let echec = false;

  const rapport = Array.isArray(o.rapport) ? (o.rapport as LigneDuRapport[]) : [];
  for (const l of rapport) {
    const etat = texte(l.etat);
    const titre = texte(l.titre) || "(sans titre)";
    const mention = typeof l.mention === "string" && l.mention ? l.mention : "personne";
    lignes.push(`  ${etat} — ${titre} — mention : ${mention}`);

    if (ETATS_EN_ECHEC.has(etat)) {
      echec = true;
      const detail = texte(l.detail);
      if (detail) lignes.push(`    ${detail}`);
    }

    // Le rappel est posté, mais sans ses ✅ ❌ ❓ : une permission à accorder, qui
    // se reproduira chaque soir. À voir, même si rien n'est perdu.
    const echecsReactions = l.reactions?.echecs;
    if (Array.isArray(echecsReactions) && echecsReactions.length > 0) {
      echec = true;
      lignes.push(
        `    réactions non posées (${echecsReactions.length}) : « Ajouter des réactions » et « Voir les anciens messages » pour le bot.`,
      );
    }
  }

  return { echec, lignes };
}
