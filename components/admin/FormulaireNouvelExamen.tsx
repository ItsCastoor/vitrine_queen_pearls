"use client";

import { useActionState } from "react";
import { creerUnExamen } from "@/app/admin/(panel)/examens/actions";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { AlerteRefus } from "@/components/espace/AlerteRefus";
import { MESSAGES_ERREUR } from "@/lib/examens/messages";
import { DATE_EXAMEN_MIN, ETAT_INITIAL } from "@/lib/examens/saisie";
import { messageDe } from "@/lib/messages";
import { NIVEAUX } from "@/lib/niveaux";

/**
 * Ouvrir un examen. Composant client pour une seule raison : un refus (date, note, grille vide…)
 * doit s'afficher SANS perdre ce qui a été saisi. Tous les champs sont NON contrôlés (`defaultValue`,
 * que la remise à zéro de React 19 respecte, menus compris) et le formulaire se remonte sur la
 * saisie renvoyée par l'action (`key={etat.essai}`) — voir `lib/examens/saisie.ts`.
 */

export interface FicheProposee {
  id: number;
  nom: string;
  /** « Intermédiaire », ou « non classée (débutante) » : déjà rédigé par la page. */
  niveauLibelle: string;
}

const champ = "w-full rounded-lg border border-or/30 bg-white/70 px-4 py-3 outline-none focus:border-or";
const etiquette = "qp-overline mb-2 block";

export function FormulaireNouvelExamen({
  fiches,
  aujourdHui,
  evaluatrice,
}: {
  fiches: FicheProposee[];
  aujourdHui: string;
  evaluatrice: string;
}) {
  const [etat, envoyer] = useActionState(creerUnExamen, ETAT_INITIAL);
  const saisie = etat.saisie;
  const dit = (cle: string, defaut: string) => saisie?.[cle] ?? defaut;

  return (
    <form key={etat.essai} action={envoyer} className="qp-card mt-6 max-w-2xl space-y-6 p-8">
      <AlerteRefus message={messageDe(MESSAGES_ERREUR, etat.erreur)} />

      <div>
        <label htmlFor="fiche" className={etiquette}>
          Membre *
        </label>
        <select id="fiche" name="fiche" required defaultValue={dit("fiche", "")} className={champ}>
          <option value="" disabled>
            — Choisir une fiche —
          </option>
          {fiches.map((f) => (
            <option key={f.id} value={f.id}>
              {f.nom} — {f.niveauLibelle}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="niveau" className={etiquette}>
          Niveau examiné
        </label>
        <select id="niveau" name="niveau" defaultValue={dit("niveau", "")} className={champ} aria-describedby="aide-niveau">
          <option value="">Celui de la fiche (le niveau qu&apos;elle doit passer)</option>
          {NIVEAUX.map((n) => (
            <option key={n.id} value={n.id}>
              {n.libelle}
            </option>
          ))}
        </select>
        <p id="aide-niveau" className="mt-1 text-xs text-greypearl">
          Réussi, l&apos;examen fait passer la membre au niveau d&apos;au-dessus. La grille reprend les bases et les
          figures de ce niveau d&apos;après le Dictionnaire.
        </p>
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <div>
          <label htmlFor="date" className={etiquette}>
            Date de l&apos;examen *
          </label>
          <input
            id="date"
            name="date"
            type="date"
            required
            min={DATE_EXAMEN_MIN}
            max={aujourdHui}
            defaultValue={dit("date", aujourdHui)}
            className={champ}
          />
        </div>
        <div>
          <label htmlFor="evaluatrice" className={etiquette}>
            Évaluatrice
          </label>
          <input id="evaluatrice" name="evaluatrice" type="text" maxLength={191} defaultValue={dit("evaluatrice", evaluatrice)} className={champ} />
        </div>
        <div>
          <label htmlFor="cheval" className={etiquette}>
            Cheval
          </label>
          <input id="cheval" name="cheval" type="text" maxLength={191} defaultValue={dit("cheval", "")} className={champ} />
        </div>
        <div>
          <label htmlFor="lieu" className={etiquette}>
            Lieu
          </label>
          <input id="lieu" name="lieu" type="text" maxLength={191} defaultValue={dit("lieu", "")} className={champ} />
        </div>
      </div>

      <fieldset className="rounded-lg border border-or/20 p-4">
        <legend className="qp-overline px-2">Examen déjà passé avant le site</legend>
        <label className="flex items-start gap-2 text-sm text-ink/80">
          <input
            type="checkbox"
            name="sans-grille"
            value="oui"
            defaultChecked={saisie?.["sans-grille"] === "oui"}
            className="mt-1 h-4 w-4 accent-or"
          />
          <span>
            Pas de grille : je reprends un résultat connu (procès-verbal, diplôme déjà remis). Le verdict se saisit
            directement ; la note est facultative.
          </span>
        </label>
        <label htmlFor="note-manuelle" className="mt-4 block text-xs text-greypearl">
          Note du procès-verbal, sur 20 (seulement pour un examen sans grille)
        </label>
        <input
          id="note-manuelle"
          name="note-manuelle"
          type="text"
          inputMode="decimal"
          placeholder="ex. 14,5"
          pattern="\d{1,2}([.,]\d{1,2})?"
          title="Un nombre de 0 à 20, avec une virgule ou un point (deux décimales au plus)"
          maxLength={5}
          defaultValue={dit("note-manuelle", "")}
          className={`${champ} mt-1 max-w-48`}
        />
      </fieldset>

      <BoutonEnvoi className="qp-btn qp-btn--solid" enCours="Création…">
        Créer l&apos;examen
      </BoutonEnvoi>
    </form>
  );
}
