"use client";

import { useActionState, useMemo, useState } from "react";
import { enregistrerUnExamen } from "@/app/admin/(panel)/examens/actions";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { AlerteRefus } from "@/components/espace/AlerteRefus";
import {
  APPRECIATIONS,
  RESULTATS,
  bilanDeLaGrille,
  formaterNote,
  formaterPoints,
  lireAppreciation,
  type AppreciationId,
  type ResultatId,
} from "@/lib/examens/core";
import { MESSAGES_ERREUR } from "@/lib/examens/messages";
import { DATE_EXAMEN_MIN, ETAT_INITIAL, type EtatExamen } from "@/lib/examens/saisie";
import { messageDe } from "@/lib/messages";

/**
 * La saisie d'un examen : la grille d'appréciations et la note, qui se calcule EN DIRECT à chaque case
 * cochée, par `bilanDeLaGrille` — la même formule que celle du serveur (`lib/examens/core.ts`).
 *
 * Ce que la page montre n'est qu'un confort : elle n'envoie JAMAIS la note, seulement les
 * appréciations, et le serveur recalcule tout avant d'accepter « validé ». Les cases sont contrôlées
 * (la note en dépend) ; tout le reste du formulaire — le menu du verdict compris — est non contrôlé, et le parent remonte le tout
 * (`key`) sur les valeurs enregistrées : un champ non contrôlé ignore un nouveau `defaultValue`, et
 * React 19 remet un formulaire à zéro après chaque action — voir AGENTS.md, « Espace membre ».
 *
 * Un refus qui tombe AVANT l'écriture (date, note, base) revient comme un état avec la saisie
 * (`lib/examens/saisie.ts`) : le formulaire se remonte dessus (`key={etat.essai}`) au lieu de perdre
 * quarante appréciations dans une redirection.
 */

export interface LigneSaisie {
  id: number;
  label: string;
  kind: "base" | "figure";
  rating: AppreciationId | null;
}

export interface ValeursExamen {
  date: string;
  evaluatrice: string;
  cheval: string;
  lieu: string;
  observations: string;
  /** Reprise sans grille : « 14,5 », ou vide. */
  noteManuelle: string;
  resultat: ResultatId | null;
}

const champ = "w-full rounded-lg border border-or/30 bg-white/70 px-4 py-3 outline-none focus:border-or";
const etiquette = "qp-overline mb-2 block";

function Titre({ children }: { children: React.ReactNode }) {
  return <h2 className="qp-title mt-8 text-2xl text-ink">{children}</h2>;
}

interface Props {
  id: number;
  lignes: LigneSaisie[];
  avecGrille: boolean;
  valeurs: ValeursExamen;
  aujourdHui: string;
}

export function GrilleExamen(props: Props) {
  const [etat, envoyer] = useActionState(enregistrerUnExamen, ETAT_INITIAL);
  return (
    <form action={envoyer} className="mt-6 max-w-4xl">
      <input type="hidden" name="id" value={props.id} />
      <Saisie key={etat.essai} {...props} etat={etat} />
    </form>
  );
}

function Saisie({ lignes, avecGrille, valeurs, aujourdHui, etat }: Props & { etat: EtatExamen }) {
  const saisie = etat.saisie;
  const dit = (cle: string, defaut: string) => saisie?.[cle] ?? defaut;
  const [notes, setNotes] = useState<Record<number, AppreciationId | "">>(() =>
    Object.fromEntries(
      lignes.map((l) => {
        const reprise = saisie?.[`note-${l.id}`];
        return [l.id, reprise !== undefined ? (lireAppreciation(reprise) ?? "") : (l.rating ?? "")];
      }),
    ),
  );
  // Le verdict de DÉPART : le menu est NON contrôlé (`defaultValue`), car React ne pose `defaultSelected`
  // que pour lui — un `<select value>` revenait sur « En cours » après un refus, la remise à zéro de
  // React 19 passant par-dessus (constaté en revue). `resultat` ne sert qu'à avertir (`empeche`).
  const [resultatDepart] = useState<ResultatId | "">(() => {
    const reprise = saisie?.resultat;
    return reprise !== undefined ? ((RESULTATS.find((r) => r.id === reprise)?.id ?? "") as ResultatId | "") : (valeurs.resultat ?? "");
  });
  const [resultat, setResultat] = useState<ResultatId | "">(resultatDepart);

  const bilan = useMemo(
    () => bilanDeLaGrille(lignes.map((l) => ({ rating: lireAppreciation(notes[l.id]) }))),
    [lignes, notes],
  );

  const bases = lignes.filter((l) => l.kind === "base");
  const figures = lignes.filter((l) => l.kind !== "base");

  // Ce que « validé » demanderait, dit AVANT l'envoi : le serveur refuse de toute façon.
  const empeche =
    resultat !== "valide" || !avecGrille
      ? null
      : bilan.lignes === 0
        ? "La grille est vide."
        : !bilan.complet
          ? `Il reste ${bilan.lignes - bilan.notees} ligne${bilan.lignes - bilan.notees > 1 ? "s" : ""} à noter avant de pouvoir valider.`
          : !bilan.atteint10
            ? "La note n'atteint pas 10/20 : l'examen ne peut pas être validé."
            : null;

  function ligne(l: LigneSaisie) {
    const nom = `note-${l.id}`;
    const libelle = `lib-${l.id}`;
    return (
      <div
        key={l.id}
        role="radiogroup"
        aria-labelledby={libelle}
        className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-or/10 py-3"
      >
        <span id={libelle} className="min-w-48 flex-1 text-sm font-medium text-ink">
          {l.label}
        </span>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {APPRECIATIONS.map((a) => (
            <label key={a.id} className="flex items-center gap-2 text-sm text-ink/80">
              <input
                type="radio"
                name={nom}
                value={a.id}
                checked={notes[l.id] === a.id}
                onChange={() => setNotes((n) => ({ ...n, [l.id]: a.id }))}
                className="h-4 w-4 accent-or"
              />
              {a.libelle} <span className="text-xs text-greypearl">({a.valeur})</span>
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm text-greypearl">
            <input
              type="radio"
              name={nom}
              value=""
              checked={notes[l.id] === ""}
              onChange={() => setNotes((n) => ({ ...n, [l.id]: "" }))}
              className="h-4 w-4 accent-or"
            />
            Non noté
          </label>
        </div>
      </div>
    );
  }

  return (
    <>
      <AlerteRefus message={messageDe(MESSAGES_ERREUR, etat.erreur)} />

      {avecGrille ? (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="sticky top-0 z-10 -mx-2 mb-2 rounded-lg border border-or/30 bg-nacre/95 px-4 py-3 backdrop-blur"
        >
          <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="qp-title text-3xl text-ink">
              {formaterNote(bilan.noteSur20)}
              <span className="text-lg text-greypearl"> / 20</span>
            </span>
            <span className="text-sm text-ink/70">
              {formaterPoints(bilan.points)} point{bilan.points > 2 ? "s" : ""} sur {formaterPoints(bilan.maximum)} ·{" "}
              {bilan.notees} ligne{bilan.notees > 1 ? "s" : ""} sur {bilan.lignes} notée{bilan.notees > 1 ? "s" : ""}
            </span>
            <span className={`text-sm font-medium ${bilan.atteint10 ? "text-or-deep" : "text-danger"}`}>
              {bilan.atteint10 ? "✓ 10/20 atteint" : "✗ sous 10/20"}
              {!bilan.complet && bilan.lignes > 0 ? " (note provisoire)" : ""}
            </span>
          </p>
        </div>
      ) : (
        <div className="qp-card mb-2 p-6">
          <p className="mb-4 text-sm text-ink/70">
            Examen passé avant le site : il n&apos;y a pas de grille à noter. L&apos;évaluatrice atteste le résultat ; la
            note du procès-verbal, si on l&apos;a, est facultative.
          </p>
          <label htmlFor="note-manuelle" className={etiquette}>
            Note du procès-verbal (sur 20, facultative)
          </label>
          <input
            id="note-manuelle"
            name="note-manuelle"
            type="text"
            inputMode="decimal"
            defaultValue={dit("note-manuelle", valeurs.noteManuelle)}
            placeholder="ex. 14,5"
            pattern="\d{1,2}([.,]\d{1,2})?"
            title="Un nombre de 0 à 20, avec une virgule ou un point (deux décimales au plus)"
            maxLength={5}
            className={`${champ} max-w-48`}
          />
        </div>
      )}

      {avecGrille && bases.length > 0 && (
        <>
          <Titre>Les bases</Titre>
          <div>{bases.map(ligne)}</div>
        </>
      )}
      {avecGrille && figures.length > 0 && (
        <>
          <Titre>Les figures</Titre>
          <div>{figures.map(ligne)}</div>
        </>
      )}

      <Titre>L&apos;examen</Titre>
      <div className="qp-card mt-4 grid gap-6 p-6 sm:grid-cols-2">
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
            defaultValue={dit("date", valeurs.date)}
            className={champ}
          />
        </div>
        <div>
          <label htmlFor="evaluatrice" className={etiquette}>
            Évaluatrice
          </label>
          <input id="evaluatrice" name="evaluatrice" type="text" maxLength={191} defaultValue={dit("evaluatrice", valeurs.evaluatrice)} className={champ} />
        </div>
        <div>
          <label htmlFor="cheval" className={etiquette}>
            Cheval
          </label>
          <input id="cheval" name="cheval" type="text" maxLength={191} defaultValue={dit("cheval", valeurs.cheval)} className={champ} />
        </div>
        <div>
          <label htmlFor="lieu" className={etiquette}>
            Lieu
          </label>
          <input id="lieu" name="lieu" type="text" maxLength={191} defaultValue={dit("lieu", valeurs.lieu)} className={champ} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="observations" className={etiquette}>
            Observations
          </label>
          <textarea id="observations" name="observations" rows={5} maxLength={5000} defaultValue={dit("observations", valeurs.observations)} className={champ} />
        </div>
      </div>

      <Titre>Résultat</Titre>
      <div className="qp-card mt-4 p-6">
        <label htmlFor="resultat" className={etiquette}>
          Verdict
        </label>
        <select
          id="resultat"
          name="resultat"
          defaultValue={resultatDepart}
          onChange={(e) => setResultat(e.target.value as ResultatId | "")}
          className={`${champ} max-w-xs`}
          aria-describedby="aide-resultat"
        >
          <option value="">En cours</option>
          {RESULTATS.map((r) => (
            <option key={r.id} value={r.id}>
              {r.libelle}
            </option>
          ))}
        </select>
        <p id="aide-resultat" className="mt-2 text-xs text-greypearl">
          « Validé » demande toutes les lignes notées et au moins 10/20. Il fait passer la membre au niveau
          d&apos;au-dessus, verrouille l&apos;examen et ouvre le diplôme. « À retravailler » et « Nouvelle
          évaluation » sont votre décision : jamais déduits de la note.
        </p>
        {empeche && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {empeche}
          </p>
        )}
      </div>

      <div className="mt-8">
        <BoutonEnvoi className="qp-btn qp-btn--solid">Enregistrer</BoutonEnvoi>
      </div>
    </>
  );
}
