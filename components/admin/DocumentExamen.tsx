"use client";

import Image from "next/image";
import { useActionState, useMemo, useState } from "react";
import { creerUnExamen, enregistrerUnExamen } from "@/app/admin/(panel)/examens/actions";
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
import { enDeuxColonnes, grillePourNiveau } from "@/lib/examens/grille";
import { MESSAGES_ERREUR } from "@/lib/examens/messages";
import { DATE_EXAMEN_MIN, ETAT_INITIAL, type EtatExamen } from "@/lib/examens/saisie";
import { messageDe } from "@/lib/messages";
import { NIVEAUX, estNiveau, type NiveauId } from "@/lib/niveaux";

/**
 * LA GRILLE D'ÉVALUATION DU CLUB, en formulaire : le document « Grille d'évaluation Dressage » reproduit
 * tel quel — en-tête (candidat, cheval, niveau, évaluateur, date, lieu), les Bases, les Figures en deux
 * tableaux, les observations, le résultat final, la note finale — dont chaque ligne se coche en
 * « Acquis », « En cours » ou « Pas maîtrisé ». La note sur 20 se calcule en direct.
 *
 * Une seule page sert à ouvrir un examen (`creation`), à le remplir (`edition`) et à le relire une fois
 * validé (`lecture`) : c'est le même document. La grille vient de `grillePourNiveau` (code, UNE par
 * niveau : celles qui existent sont dans `GRILLES`), jamais du Dictionnaire : un examen se passe
 * même si le Dictionnaire est vide. À l'ouverture, la grille affichée suit le niveau examiné — celui qu'on
 * choisit, sinon celui que la candidate doit passer — et changer de niveau repart d'une grille vierge.
 *
 * Ce que la page montre n'est qu'un confort : elle n'envoie JAMAIS la note, seulement les
 * appréciations (`note-<numéro de ligne>`), et le serveur recalcule tout avant d'accepter « validé »
 * (`bilanDeLaGrille`, la même formule des deux côtés).
 *
 * Les cases sont CONTRÔLÉES (la note en dépend) et envoient leur valeur par un champ caché ; tout le
 * reste du formulaire est NON contrôlé (`defaultValue`), et le parent remonte le tout (`key`) sur la
 * saisie renvoyée par un refus ou sur les valeurs enregistrées — React 19 remet un formulaire à zéro
 * après chaque action (voir AGENTS.md, « Espace membre » et « Examens de niveau »).
 */

export interface FicheProposee {
  id: number;
  nom: string;
  /** « Intermédiaire », ou « non classée (débutante) » : déjà rédigé par la page. */
  niveauLibelle: string;
  /** Le niveau que la fiche doit passer (`niveauAPasser`) : celui dont on affiche la grille par défaut. */
  niveauId: NiveauId;
}

export interface LigneSaisie {
  /** Le numéro de la ligne dans la grille du club : la clé du champ `note-<numero>`. */
  numero: number;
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

interface Props {
  mode: "creation" | "edition" | "lecture";
  /** Édition : l'examen enregistré. */
  id?: number;
  /** Création : les fiches proposées comme candidates. */
  fiches?: FicheProposee[];
  /** Édition et lecture : le nom de la candidate et le niveau examiné, déjà rédigé. */
  candidat?: string;
  niveauLibelle?: string;
  /** Édition et lecture : les lignes PHOTOGRAPHIÉES à la création. */
  lignes?: LigneSaisie[];
  /** Édition et lecture : faux pour un examen repris d'avant le site. */
  avecGrille?: boolean;
  valeurs: ValeursExamen;
  aujourdHui: string;
}

const AUCUNE_LIGNE: LigneSaisie[] = [];

/**
 * Le niveau dont on affiche la grille : celui choisi, sinon celui que la fiche choisie doit passer, sinon —
 * tant qu'aucune fiche n'est choisie — celui des Débutants (comme `niveauAPasser` pour une fiche non classée) :
 * la page s'ouvre sur le document, on ne l'attend pas.
 */
function niveauEffectifDe(fiches: readonly FicheProposee[], fiche: string, niveau: string): NiveauId {
  if (estNiveau(niveau)) return niveau;
  return fiches.find((f) => String(f.id) === fiche)?.niveauId ?? "debutant";
}

function libelleDuNiveau(niveau: NiveauId): string {
  return NIVEAUX.find((n) => n.id === niveau)?.libelle ?? niveau;
}

/** Les niveaux dont la grille existe, déduits de `GRILLES` : ajouter une grille n'oblige à retoucher aucun texte. */
const niveauxAvecGrille = NIVEAUX.filter((n) => grillePourNiveau(n.id) !== null)
  .map((n) => n.libelle)
  .join(", ");

/** Les trois signes du document, devant « Acquis », « En cours », « Pas maîtrisé ». */
const SIGNES: Record<AppreciationId, string> = { acquis: "✓", en_cours: "☾", non_maitrise: "✦" };


export function DocumentExamen(props: Props) {
  const [etat, envoyer] = useActionState(props.mode === "creation" ? creerUnExamen : enregistrerUnExamen, ETAT_INITIAL);
  if (props.mode === "lecture") {
    return (
      <div className="mt-6 w-full max-w-5xl">
        <Document {...props} etat={ETAT_INITIAL} />
      </div>
    );
  }
  return (
    <form action={envoyer} className="mt-6 w-full max-w-5xl">
      {props.id !== undefined && <input type="hidden" name="id" value={props.id} />}
      <Document key={etat.essai} {...props} etat={etat} />
    </form>
  );
}

function Marque({ coche, texte }: { coche: boolean; texte: string }) {
  return (
    <span role="img" aria-label={`${texte} : ${coche ? "coché" : "non coché"}`} className={`qp-g-case ${coche ? "qp-g-case--cochee" : ""}`}>
      {coche ? "✓" : ""}
    </span>
  );
}

/**
 * Une case du document : un BOUTON RADIO habillé en case carrée. Une ligne n'a qu'une réponse, donc c'est
 * un vrai groupe (même `name`) : un seul arrêt de tabulation par ligne, flèches pour passer d'une
 * réponse à l'autre, « 1 sur 3 » annoncé aux lecteurs d'écran — trois cases à cocher indépendantes
 * auraient demandé 69 arrêts pour 23 lignes. Un radio ne se décoche pas de lui-même : recliquer (ou
 * Espace, Suppr) sur la case cochée l'efface (`onEffacer`), comme on gommerait la croix sur le papier. Le
 * `<input>` est masqué (`sr-only`) mais reste focalisable ; `input:checked + .qp-g-case` dessine l'état.
 * Les radios n'envoient rien d'utile : la valeur part par un champ caché `note-<numéro>`, qui existe
 * aussi quand rien n'est coché (une ligne décochée doit pouvoir redevenir « non notée »).
 */
function CaseExclusive({
  groupe,
  valeur,
  libelle,
  coche,
  onChoisir,
  onEffacer,
}: {
  groupe: string;
  valeur: string;
  libelle: string;
  coche: boolean;
  onChoisir: () => void;
  onEffacer: () => void;
}) {
  return (
    <>
      <input
        type="radio"
        name={groupe}
        value={valeur}
        checked={coche}
        onChange={onChoisir}
        onClick={() => {
          if (coche) onEffacer();
        }}
        onKeyDown={(e) => {
          // Au clavier, Espace ne « re-clique » pas un radio déjà coché : on l'efface nous-mêmes.
          if (coche && (e.key === " " || e.key === "Delete" || e.key === "Backspace")) {
            e.preventDefault();
            onEffacer();
          }
        }}
        aria-label={libelle}
        className="sr-only"
      />
      <span aria-hidden="true" className="qp-g-case">
        ✓
      </span>
    </>
  );
}

function Zone({ id, label, lecture, children }: { id: string; label: string; lecture: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col @md:flex-row @md:items-baseline @md:gap-3">
      {lecture ? (
        <span className="qp-g-etiquette">{label} :</span>
      ) : (
        <label htmlFor={id} className="qp-g-etiquette">
          {label} :
        </label>
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Un titre de section du document : filet doré, étincelle, et la pilule du club (« Bases », « Figures »). */
function TitreDeSection({ nom, libelle, hauteur }: { nom: "bases" | "figures"; libelle: string; hauteur: number }) {
  return (
    <div className="mt-8 mb-4 flex items-center gap-2 sm:gap-3">
      <span className="qp-g-filet" aria-hidden="true" />
      <span className="qp-g-etincelle" aria-hidden="true">
        ✦
      </span>
      <h2 className={`qp-g-pilule qp-g-pilule--${nom}`}>
        <Image src={`/grille/pilule-${nom}.webp`} alt={libelle} width={440} height={hauteur} unoptimized className="h-auto w-full" />
      </h2>
      <span className="qp-g-etincelle" aria-hidden="true">
        ✦
      </span>
      <span className="qp-g-filet qp-g-filet--d" aria-hidden="true" />
    </div>
  );
}

function Document({ mode, fiches = [], candidat, niveauLibelle, lignes = AUCUNE_LIGNE, avecGrille: avecGrilleEnregistree = true, valeurs, aujourdHui, etat }: Props & { etat: EtatExamen }) {
  const lecture = mode === "lecture";
  const creation = mode === "creation";
  const saisie = etat.saisie;
  const dit = (cle: string, defaut: string) => saisie?.[cle] ?? defaut;

  // Création : « examen déjà passé avant le site » se coche, et fait disparaître la grille. Sinon l'examen
  // a été créé avec ou sans grille, et ne change plus.
  const [sansGrille, setSansGrille] = useState(() => (creation ? saisie?.["sans-grille"] === "oui" : false));

  // Création : la grille suit le NIVEAU examiné. Les deux menus restent non contrôlés (`defaultValue`) ;
  // on ne garde ici que ce qu'ils ont dit, pour savoir quelle grille dessiner. Le formulaire est remonté
  // sur la saisie après un refus, donc ces états repartent de ce qui avait été choisi.
  const [ficheChoisie, setFicheChoisie] = useState(() => (creation ? (saisie?.fiche ?? "") : ""));
  const [niveauChoisi, setNiveauChoisi] = useState(() => (creation ? (saisie?.niveau ?? "") : ""));
  const niveauEffectif = creation ? niveauEffectifDe(fiches, ficheChoisie, niveauChoisi) : null;
  const grilleDuNiveau = niveauEffectif ? grillePourNiveau(niveauEffectif) : null;
  const avecGrille = creation ? !sansGrille && grilleDuNiveau !== null : avecGrilleEnregistree;
  // Un examen repris d'avant le site : sans grille, verdict direct, note du procès-verbal facultative.
  const modeReprise = creation ? sansGrille : !avecGrilleEnregistree;

  const lignesDuDocument = useMemo<LigneSaisie[]>(
    () => (creation ? (grilleDuNiveau ?? []).map((l) => ({ numero: l.numero, label: l.label, kind: l.kind, rating: null })) : lignes),
    [creation, grilleDuNiveau, lignes],
  );

  const [notes, setNotes] = useState<Record<number, AppreciationId | "">>(() =>
    Object.fromEntries(
      lignesDuDocument.map((l) => {
        const reprise = saisie?.[`note-${l.numero}`];
        return [l.numero, reprise !== undefined ? (lireAppreciation(reprise) ?? "") : (l.rating ?? "")];
      }),
    ),
  );
  // Changer de niveau change de grille : les numéros de ligne ne désignent plus les mêmes figures, on repart
  // d'une grille vierge plutôt que de garder des croix sur des lignes qui ne sont plus les mêmes.
  function choisir(fiche: string, niveau: string) {
    if (niveauEffectifDe(fiches, fiche, niveau) !== niveauEffectif) setNotes({});
    setFicheChoisie(fiche);
    setNiveauChoisi(niveau);
  }

  const [resultat, setResultat] = useState<ResultatId | "">(() => {
    const reprise = saisie?.resultat;
    return reprise !== undefined ? (RESULTATS.find((r) => r.id === reprise)?.id ?? "") : (valeurs.resultat ?? "");
  });

  const bilan = useMemo(
    () => bilanDeLaGrille(lignesDuDocument.map((l) => ({ rating: lireAppreciation(notes[l.numero]) }))),
    [lignesDuDocument, notes],
  );

  const bases = lignesDuDocument.filter((l) => l.kind === "base");
  const figures = lignesDuDocument.filter((l) => l.kind !== "base");
  const [colonneGauche, colonneDroite] = enDeuxColonnes(figures);

  // Ce que « validé » demanderait, dit AVANT l'envoi : le serveur refuse de toute façon.
  const empeche =
    resultat !== "valide" || !avecGrille
      ? null
      : bilan.lignes === 0
        ? "La grille est vide."
        : !bilan.complet
          ? `Il reste ${bilan.lignes - bilan.notees} ligne${bilan.lignes - bilan.notees > 1 ? "s" : ""} à cocher avant de pouvoir valider.`
          : !bilan.atteint10
            ? "La note n'atteint pas 10/20 : l'examen ne peut pas être validé."
            : null;

  // Une FONCTION de rendu appelée ci-dessous, pas un composant : déclaré ici, un composant serait un
  // nouveau type à chaque rendu et React remonterait les tableaux — le focus quitterait la case cochée.
  function tableau(titre: string, lignesDuTableau: LigneSaisie[]) {
    return (
      <div key={titre} className="qp-g-tableau">
        <table>
          <caption className="sr-only">{titre}</caption>
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Ligne de la grille</span>
              </th>
              {APPRECIATIONS.map((a) => (
                <th key={a.id} scope="col">
                  <span aria-hidden="true" className="block text-sm">
                    {SIGNES[a.id]}
                  </span>
                  {a.libelle}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lignesDuTableau.map((l) => (
              <tr key={l.numero}>
                <th scope="row">{l.label}</th>
                {APPRECIATIONS.map((a) => {
                  const coche = notes[l.numero] === a.id;
                  return (
                    <td key={a.id} className="p-0 text-center">
                      {lecture ? (
                        <span className="flex h-11 items-center justify-center">
                          <Marque coche={coche} texte={`${l.label}, ${a.libelle}`} />
                        </span>
                      ) : (
                        <label className="flex h-11 cursor-pointer items-center justify-center">
                          <CaseExclusive
                            groupe={`ligne-${l.numero}`}
                            valeur={a.id}
                            libelle={`${l.label} : ${a.libelle}`}
                            coche={coche}
                            onChoisir={() => setNotes((n) => ({ ...n, [l.numero]: a.id }))}
                            onEffacer={() => setNotes((n) => ({ ...n, [l.numero]: "" }))}
                          />
                        </label>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!lecture &&
          lignesDuTableau.map((l) => <input key={l.numero} type="hidden" name={`note-${l.numero}`} value={notes[l.numero] ?? ""} />)}
      </div>
    );
  }

  return (
    <>
      <AlerteRefus message={messageDe(MESSAGES_ERREUR, etat.erreur)} />

      {avecGrille && !lecture && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="sticky top-0 z-10 -mx-2 mb-4 rounded-lg border border-or/30 bg-nacre/95 px-4 py-3 backdrop-blur"
        >
          <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="qp-title text-3xl text-ink lining-nums">
              {formaterNote(bilan.noteSur20)}
              <span className="text-lg text-greypearl"> / 20</span>
            </span>
            <span className="text-sm text-ink/70 max-sm:sr-only">
              {formaterPoints(bilan.points)} point{bilan.points >= 4 ? "s" : ""} sur {formaterPoints(bilan.maximum)} ·{" "}
              {bilan.notees} ligne{bilan.notees > 1 ? "s" : ""} sur {bilan.lignes} cochée{bilan.notees > 1 ? "s" : ""}
            </span>
            <span className={`text-sm font-medium ${bilan.atteint10 ? "text-or-deep" : "text-danger"}`}>
              {bilan.atteint10 ? "✓ 10/20 atteint" : "✗ sous 10/20"}
              {!bilan.complet && bilan.lignes > 0 ? " (note provisoire)" : ""}
            </span>
          </p>
        </div>
      )}

      <div className="qp-g">
        <div className="qp-g-page">
          <span className="qp-g-fond" aria-hidden="true" />
          <span className="qp-g-lignes" aria-hidden="true" />
          <span className="qp-g-haut" aria-hidden="true" />
          <span className="qp-g-bas" aria-hidden="true" />

          <header className="qp-g-titre mx-auto">
            <Image
              src="/grille/titre.webp"
              alt="Queen Pearls, club équestre : grille d'évaluation Dressage"
              width={1200}
              height={513}
              priority
              unoptimized
              className="h-auto w-full"
            />
          </header>

          <div className="qp-g-boite mt-[0.6cqw] grid gap-x-10 gap-y-4 p-4 @2xl:grid-cols-2 @2xl:px-[3cqw] @2xl:py-[2cqw]">
            <div className="space-y-4">
              <Zone id="fiche" label="Candidat" lecture={lecture || !creation}>
                {creation ? (
                  <select
                    id="fiche"
                    name="fiche"
                    required
                    defaultValue={dit("fiche", "")}
                    onChange={(e) => choisir(e.target.value, niveauChoisi)}
                    className="qp-g-champ"
                  >
                    <option value="" disabled>
                      — Choisir une fiche —
                    </option>
                    {fiches.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nom} — {f.niveauLibelle}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="qp-g-champ">{candidat ?? "—"}</p>
                )}
              </Zone>
              <Zone id="cheval" label="Cheval" lecture={lecture}>
                {lecture ? (
                  <p className="qp-g-champ min-h-9">{valeurs.cheval || "—"}</p>
                ) : (
                  <input id="cheval" name="cheval" type="text" maxLength={191} defaultValue={dit("cheval", valeurs.cheval)} className="qp-g-champ" />
                )}
              </Zone>
              <Zone id="niveau" label="Niveau" lecture={lecture || !creation}>
                {creation ? (
                  <select
                    id="niveau"
                    name="niveau"
                    defaultValue={dit("niveau", "")}
                    onChange={(e) => choisir(ficheChoisie, e.target.value)}
                    className="qp-g-champ"
                    aria-describedby="aide-niveau"
                  >
                    <option value="">Celui que la fiche doit passer</option>
                    {NIVEAUX.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.libelle}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="qp-g-champ">{niveauLibelle ?? "—"}</p>
                )}
              </Zone>
            </div>
            <div className="space-y-4">
              <Zone id="evaluatrice" label="Évaluateur" lecture={lecture}>
                {lecture ? (
                  <p className="qp-g-champ min-h-9">{valeurs.evaluatrice || "—"}</p>
                ) : (
                  <input id="evaluatrice" name="evaluatrice" type="text" maxLength={191} defaultValue={dit("evaluatrice", valeurs.evaluatrice)} className="qp-g-champ" />
                )}
              </Zone>
              <Zone id="date" label="Date" lecture={lecture}>
                {lecture ? (
                  <p className="qp-g-champ min-h-9">{valeurs.date || "—"}</p>
                ) : (
                  <input
                    id="date"
                    name="date"
                    type="date"
                    required
                    min={DATE_EXAMEN_MIN}
                    max={aujourdHui}
                    defaultValue={dit("date", valeurs.date)}
                    className="qp-g-champ"
                  />
                )}
              </Zone>
              <Zone id="lieu" label="Lieu" lecture={lecture}>
                {lecture ? (
                  <p className="qp-g-champ min-h-9">{valeurs.lieu || "—"}</p>
                ) : (
                  <input id="lieu" name="lieu" type="text" maxLength={191} defaultValue={dit("lieu", valeurs.lieu)} className="qp-g-champ" />
                )}
              </Zone>
            </div>
            {creation && (
              <>
                <input type="hidden" name="niveau-affiche" value={niveauEffectif ?? ""} />
                <p id="aide-niveau" className="text-xs opacity-70 @2xl:col-span-2">
                  {niveauEffectif ? `Examen du niveau ${libelleDuNiveau(niveauEffectif)}. ` : ""}
                  Réussi (« Validé »), l&apos;examen fait passer la membre au niveau d&apos;au-dessus.
                </p>
              </>
            )}
          </div>

          {creation && (
            <label className="mt-4 flex items-start gap-2 text-sm opacity-90">
              <input
                type="checkbox"
                name="sans-grille"
                value="oui"
                checked={sansGrille}
                onChange={(e) => setSansGrille(e.target.checked)}
                className="mt-1 h-4 w-4 accent-or"
              />
              <span>
                <strong className="font-medium">Examen déjà passé avant le site</strong> : pas de grille à cocher, je reprends
                un résultat connu (procès-verbal, diplôme déjà remis). Le résultat final se choisit directement ; la note
                est facultative.
              </span>
            </label>
          )}

          {avecGrille ? (
            <>
              {!lecture && (
                <p className="mt-6 text-center text-xs opacity-70">
                  Une seule case par ligne : en cocher une autre remplace la première, et cliquer de nouveau sur la case
                  cochée l&apos;efface (ligne non notée) ; au clavier, Espace ou Suppr sur la case cochée l&apos;efface.
                </p>
              )}
              <TitreDeSection nom="bases" libelle="Bases" hauteur={121} />
              <div className="grid items-center gap-4 @2xl:grid-cols-[14.3cqw_1fr] @2xl:gap-[1.6cqw]">
                <Image
                  src="/grille/medaillon-rose.webp"
                  alt=""
                  width={340}
                  height={340}
                  unoptimized
                  aria-hidden="true"
                  className="qp-g-medaillon--rose hidden h-auto @2xl:block"
                />
                {tableau("Bases", bases)}
              </div>

              <TitreDeSection nom="figures" libelle="Figures" hauteur={110} />
              <div className="grid gap-5 @3xl:grid-cols-2 @3xl:gap-[2cqw]">
                {tableau("Figures, première colonne", colonneGauche)}
                {tableau("Figures, seconde colonne", colonneDroite)}
              </div>
            </>
          ) : modeReprise ? (
            <p className="qp-g-boite mt-8 px-4 py-3 text-sm">
              Examen passé avant le site : il n&apos;y a pas de grille à cocher. L&apos;évaluateur atteste le résultat ; la
              note du procès-verbal, si on l&apos;a, est facultative.
            </p>
          ) : null}
          {/* Région vivante TOUJOURS montée, dont seul le texte change : une région insérée avec son texte déjà
              dedans n'est pas annoncée de façon fiable, et la grille qui disparaît au changement de fiche
              (cases remises à zéro) doit se dire. */}
          {creation && (
            <div role="status" aria-live="polite">
              {!avecGrille && !modeReprise && (
                <p className="qp-g-boite mt-8 px-4 py-3 text-sm">
                  La grille d&apos;évaluation du niveau {niveauEffectif ? libelleDuNiveau(niveauEffectif) : "choisi"}{" "}
                  n&apos;a pas encore été ajoutée au site (grilles disponibles : {niveauxAvecGrille}). Pour un examen déjà
                  passé, cochez « Examen déjà passé avant le site » ci-dessus ; sinon, choisissez un autre niveau.
                </p>
              )}
            </div>
          )}

          <div className="mt-8 grid items-center gap-4 @2xl:grid-cols-[12.8cqw_1fr] @2xl:gap-[1.6cqw]">
            <Image
              src="/grille/medaillon-couronne.webp"
              alt=""
              width={340}
              height={340}
              unoptimized
              aria-hidden="true"
              className="qp-g-medaillon--couronne hidden h-auto @2xl:block"
            />
            <div className="qp-g-boite p-4 @2xl:px-[2.4cqw] @2xl:py-[1.8cqw]">
              {lecture ? (
                <p className="qp-g-texte-doc qp-g-texte-doc--titre italic">Observations / Commentaires :</p>
              ) : (
                <label htmlFor="observations" className="qp-g-texte-doc qp-g-texte-doc--titre italic">
                  Observations / Commentaires :
                </label>
              )}
              {lecture ? (
                <p className="qp-g-texte-doc qp-g-texte-doc--saisie mt-2 min-h-16 whitespace-pre-line leading-8">{valeurs.observations || "—"}</p>
              ) : (
                <textarea
                  id="observations"
                  name="observations"
                  rows={4}
                  maxLength={5000}
                  defaultValue={dit("observations", valeurs.observations)}
                  className="qp-g-lignage mt-2"
                />
              )}
            </div>
          </div>

          <div className="mt-8 grid gap-5 @2xl:grid-cols-[2.27fr_1fr] @2xl:gap-[1.7cqw]">
            <fieldset className="qp-g-boite qp-g-boite--rose p-4 @2xl:px-[2.6cqw] @2xl:py-[1.6cqw]" aria-describedby={lecture ? undefined : "aide-resultat"}>
              <legend className="sr-only">Résultat final</legend>
              <Image
                src="/grille/resultat-final.webp"
                alt=""
                width={500}
                height={102}
                unoptimized
                aria-hidden="true"
                className="qp-g-script--resultat mx-auto h-auto"
              />
              <div className="mt-2 flex flex-wrap justify-center gap-x-[max(1.25rem,2.4cqw)] gap-y-3">
                {RESULTATS.map((r) => (
                  <label key={r.id} className={`qp-g-texte-doc flex items-center gap-3 ${lecture ? "" : "cursor-pointer"}`}>
                    {lecture ? (
                      <Marque coche={resultat === r.id} texte={r.libelle} />
                    ) : (
                      <CaseExclusive
                        groupe="resultat-case"
                        valeur={r.id}
                        libelle={r.libelle}
                        coche={resultat === r.id}
                        onChoisir={() => setResultat(r.id)}
                        onEffacer={() => setResultat("")}
                      />
                    )}
                    {r.libelle}
                  </label>
                ))}
              </div>
              {!lecture && <input type="hidden" name="resultat" value={resultat} />}
            </fieldset>

            <div className="qp-g-boite qp-g-boite--rose p-4 text-center @2xl:px-[1.6cqw] @2xl:py-[1.6cqw]">
              <p className="sr-only">Note finale</p>
              <Image
                src="/grille/note-finale.webp"
                alt=""
                width={410}
                height={110}
                unoptimized
                aria-hidden="true"
                className="qp-g-script--note mx-auto h-auto"
              />
              {avecGrille ? (
                <p className="qp-g-note mt-2 flex items-baseline justify-center gap-3">
                  <span className="min-w-24 border-b-2 border-[var(--g-or-ligne)] px-2 text-4xl">
                    {bilan.lignes === 0 || bilan.notees === 0 ? "—" : formaterNote(bilan.noteSur20)}
                  </span>
                  <span className="text-3xl text-[var(--g-magenta)]">/</span>
                  <span className="text-3xl">20</span>
                  {!bilan.complet && bilan.notees > 0 && <span className="ml-1 font-sans text-xs font-normal opacity-70">(provisoire)</span>}
                </p>
              ) : !modeReprise ? (
                <p className="qp-g-note mt-2 flex items-baseline justify-center gap-3">
                  <span className="min-w-24 border-b-2 border-[var(--g-or-ligne)] px-2 text-4xl">—</span>
                  <span className="text-3xl text-[var(--g-magenta)]">/</span>
                  <span className="text-3xl">20</span>
                </p>
              ) : lecture ? (
                <p className="qp-g-note mt-2 flex items-baseline justify-center gap-3">
                  <span className="min-w-24 border-b-2 border-[var(--g-or-ligne)] px-2 text-4xl">{valeurs.noteManuelle || "—"}</span>
                  <span className="text-3xl text-[var(--g-magenta)]">/</span>
                  <span className="text-3xl">20</span>
                </p>
              ) : (
                <>
                  <label htmlFor="note-manuelle" className="sr-only">
                    Note du procès-verbal sur 20, facultative
                  </label>
                  <div className="mt-2 flex items-baseline justify-center gap-2">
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
                      className="qp-g-champ max-w-28 text-center"
                    />
                    <span className="qp-g-note text-2xl">/ 20</span>
                  </div>
                  <p className="mt-2 text-xs opacity-70">Facultative : la note du procès-verbal, si on l&apos;a.</p>
                </>
              )}
            </div>
          </div>
          <div className={lecture ? "" : "pb-[10.5cqw]"}>
            {!lecture && (
              <p id="aide-resultat" className="mt-4 text-xs opacity-70">
                Rien de coché : l&apos;examen reste en cours. « Validé » demande toutes les lignes cochées et au moins 10/20 ;
                il fait passer la membre au niveau d&apos;au-dessus, verrouille l&apos;examen et ouvre le diplôme. « À
                retravailler » et « Nouvelle évaluation » sont votre décision : jamais déduits de la note.
              </p>
            )}
            {empeche && (
              <p role="alert" className="mt-3 text-sm text-danger">
                {empeche}
              </p>
            )}
          </div>
        </div>
      </div>

      {!lecture && (
        <div className="mt-8">
          <BoutonEnvoi className="qp-btn qp-btn--solid" enCours={creation ? "Création…" : "Enregistrement…"}>
            {creation ? "Enregistrer l'examen" : "Enregistrer"}
          </BoutonEnvoi>
        </div>
      )}
    </>
  );
}
