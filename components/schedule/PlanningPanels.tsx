import Link from "next/link";
import { mondayOf, weekDates, type Occurrence } from "@/lib/schedule/core";
import { maintenantIci } from "@/lib/dates";
import { estRepos } from "@/lib/presences/core";
import { CATEGORY_LIST, category, DAY_LABELS } from "@/lib/schedule/categories";
import { plage } from "@/lib/schedule/layout";
import type { Fiche } from "@/lib/schedule/reports";
import { CompteRendu } from "./CompteRendu";
import { ChoixMention, PrevientQui } from "./ChoixMention";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import {
  addOccurrence,
  cancelOccurrence,
  deleteExtra,
  updateExtra,
  replaceOccurrence,
  restoreOccurrence,
} from "@/app/admin/(panel)/emploi-du-temps/actions";

/**
 * Les deux panneaux d'édition du planning, sous la grille.
 *
 * Séparés de la page : ils portent l'essentiel du balisage, et une page qui
 * mélange la disposition d'ensemble et six formulaires devient illisible.
 *
 * Aucun composant client. Chaque panneau est une suite de formulaires qui
 * appellent les Server Actions de `actions.ts` ; l'ouverture et la fermeture se
 * font par l'URL, pas par un état React.
 */

// `qp-field` : un contour de champ à 80 % d'accent tient le 3:1 (WCAG 1.4.11) ; à 60 %, 2,45:1.
const champ = "qp-field px-3 py-2 text-sm";
const etiquette = "mb-1 block text-[11px] uppercase tracking-wider text-mist";

function OptionsCategorie() {
  return (
    <>
      {CATEGORY_LIST.map((c) => (
        <option key={c.id} value={c.id} className="bg-night-deep">
          {c.label}
        </option>
      ))}
    </>
  );
}

/** La séance n'a pas encore commencé (heure de Paris) : après, plus aucun rappel ne peut partir pour elle. */
function pasCommencee(o: Occurrence): boolean {
  const ici = maintenantIci();
  return o.date > ici.date || (o.date === ici.date && o.startTime > ici.heure);
}

/** « Mercredi 06/01 » — le jour de la semaine aide à se repérer, la date seule non. */
function jourLisible(iso: string): string {
  const i = weekDates(mondayOf(iso)).indexOf(iso);
  return `${i >= 0 ? DAY_LABELS[i] : ""} ${iso.slice(8)}/${iso.slice(5, 7)}`.trim();
}

/* ─── Panneau : une séance sélectionnée ───────────────────────────────────── */

/**
 * Les présences annoncées pour la séance, sous le nom de la fiche quand le compte
 * est relié. `illisible` : la lecture a échoué — le dire, plutôt que d'annoncer
 * que personne ne vient.
 */
export type PresencesSeance = { id: number; nom: string; sansFiche: boolean }[] | "illisible";

/** Qui vient : le plus souvent la raison du clic, donc la première section du panneau. */
function Presences({ o, presences }: { o: Occurrence; presences: PresencesSeance }) {
  if (presences === "illisible") {
    return (
      <p role="status" className="mt-5 rounded-lg border border-danger/40 bg-danger/5 px-4 py-3 text-sm text-danger">
        Les présences annoncées n&apos;ont pas pu être lues. Rechargez la page dans un instant.
      </p>
    );
  }
  if (presences.length === 0) {
    return (
      <p className="mt-5 rounded-lg border border-gold/20 px-4 py-3 text-sm text-mist">
        Aucune présence annoncée pour cette séance.
      </p>
    );
  }
  return (
    <details className="mt-5 rounded-lg border border-gold/20 p-4">
      <summary className="cursor-pointer text-sm text-gold-light">
        Présences annoncées
        <span className="ml-2 text-[11px] uppercase tracking-wider text-gold-bright">{presences.length}</span>
      </summary>
      {o.cancelled && (
        <p className="mt-3 text-[11px] text-danger">
          Séance annulée : ces présences ne comptent plus dans l&apos;obligation de personne.
        </p>
      )}
      <ul className="mt-3 flex flex-wrap gap-2">
        {presences.map((p) => (
          <li key={p.id} className="rounded-full border border-gold/25 px-3 py-1 text-sm text-ink">
            {p.nom}
            {p.sansFiche && <span className="ml-1 text-[11px] text-mist">(sans fiche)</span>}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11px] text-mist">
        Chacune s&apos;annonce elle-même, depuis l&apos;espace membre ou Discord. Le suivi de l&apos;obligation est
        sur{" "}
        <Link href="/admin/presences" className="text-gold-light underline underline-offset-2">
          l&apos;écran des présences
        </Link>
        .
      </p>
    </details>
  );
}

/**
 * Pourquoi le formulaire n'a rien enregistré.
 *
 * Un refus silencieux — le bouton se réarme, l'écran ne bouge pas — se lit
 * comme une panne. Un titre fait uniquement d'espaces satisfait le `required`
 * du navigateur, arrive au serveur, et n'y écrit rien : il faut le dire.
 */
function Refus({ erreur }: { erreur?: string }) {
  const message =
    erreur === "titre"
      ? "Le nom de l'activité ne peut pas être vide, ni fait uniquement d'espaces. Rien n'a été enregistré."
      : erreur === "heure"
        ? "L'heure de début est obligatoire. Rien n'a été enregistré."
        : null;
  if (!message) return null;

  return (
    <p
      role="status"
      className="mt-4 rounded-lg border border-danger/40 bg-danger/5 px-4 py-3 text-sm text-danger"
    >
      {message}
    </p>
  );
}

export function PanneauSeance({
  o,
  semaine,
  fiche,
  photosRefusees,
  presences,
  erreur,
}: {
  o: Occurrence;
  semaine: string;
  fiche: Fiche | null;
  photosRefusees?: number;
  /** Présences annoncées pour la séance. Non fourni si l'on n'a pas la permission de les voir. */
  presences?: PresencesSeance;
  /** Motif d'un refus du formulaire, remonté par l'URL. */
  erreur?: string;
}) {
  const cat = category(o.category);

  return (
    <section id="panneau" tabIndex={-1} className="mt-8 scroll-mt-6 rounded-xl border border-gold/30 bg-night-deep/40 p-6 outline-none">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="qp-overline">{jourLisible(o.date)}</p>
          <h2 className={`qp-title text-2xl ${o.cancelled ? "text-mist line-through" : "text-ink"}`}>
            {o.title}
          </h2>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] uppercase tracking-wider">
            <span className="text-gold-light">{plage(o)}</span>
            <span className="text-mist">{cat.label}</span>
            {o.cancelled && (
              <span className="text-danger">Annulée{o.reason ? ` — ${o.reason}` : ""}</span>
            )}
            {o.modified && !o.cancelled && (
              <span className="text-gold-bright">Modifiée cette semaine</span>
            )}
            {o.kind === "extra" && <span className="text-mist">Ajout ponctuel</span>}
            {o.kind === "event" && <span className="text-mist">Événement du site</span>}
            {/* Seulement une séance qui peut encore être rappelée : ni annulée, ni « Repos », ni déjà
                commencée. Un événement du site y figure aussi — il est rappelé comme les autres,
                avec le réglage du site. */}
            {!o.cancelled && !estRepos(o) && pasCommencee(o) && <PrevientQui mentions={o.mentions} />}
          </div>
        </div>
        <Link
          href={`/admin/emploi-du-temps?semaine=${semaine}`}
          scroll={false}
          className="qp-btn !px-4 !py-1.5 !text-xs"
        >
          Fermer
        </Link>
      </header>

      <Refus erreur={erreur} />

      {/* Le panneau s'ouvre sur ses options, TOUTES FERMÉES : on l'ouvre le plus souvent
          pour voir qui vient, et un formulaire de modification déplié d'office repoussait
          cette liste sous l'écran. Les présences viennent donc en premier. Une section ne
          s'ouvre d'elle-même que pour montrer un refus (`erreur`, `photos`). */}
      {presences && <Presences o={o} presences={presences} />}

      {o.kind === "event" ? (
        <p className="mt-5 text-sm text-mist">
          Un événement se modifie depuis{" "}
          <Link href="/admin/evenements" className="text-gold-light underline underline-offset-2">
            les événements
          </Link>
          , pas ici : il porte ses propres dates et sa page publique.
        </p>
      ) : o.kind === "extra" ? (
        <div className="mt-5 space-y-4">
          <details className="rounded-lg border border-gold/20 p-4" open={Boolean(erreur)}>
            <summary className="cursor-pointer text-sm text-gold-light">
              Modifier cette activité
            </summary>
            <form action={updateExtra} className="mt-3 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="overrideId" value={o.overrideId ?? ""} />
              <input type="hidden" name="semaine" value={semaine} />
              <p className="text-[11px] text-mist sm:col-span-2">
                Cette activité n&apos;existe que ce jour-là : il n&apos;y a pas de créneau de fond
                derrière elle, donc ce que vous laissez vide sera effacé.
              </p>
              <label>
                <span className={etiquette}>Activité *</span>
                <input name="title" required defaultValue={o.title} className={champ} />
              </label>
              <label>
                <span className={etiquette}>Catégorie</span>
                <select name="category" defaultValue={o.category} className={champ}>
                  <OptionsCategorie />
                </select>
              </label>
              <label>
                <span className={etiquette}>Début *</span>
                <input
                  name="startTime"
                  type="time"
                  required
                  defaultValue={o.startTime}
                  className={champ}
                />
              </label>
              <label>
                <span className={etiquette}>Fin</span>
                <input name="endTime" type="time" defaultValue={o.endTime ?? ""} className={champ} />
              </label>
              <label className="sm:col-span-2">
                <span className={etiquette}>Description</span>
                <textarea
                  name="description"
                  rows={2}
                  defaultValue={o.description ?? ""}
                  className={champ}
                />
              </label>
              <ChoixMention mentions={o.mentions} repli="site" />
              <BoutonEnvoi className="qp-btn qp-btn--solid !px-5 !py-2 sm:col-span-2">
                Enregistrer
              </BoutonEnvoi>
            </form>
          </details>

          {fiche && fiche.photos.length > 0 ? (
            <details className="rounded-lg border border-danger/30 p-4">
              <summary className="cursor-pointer text-sm text-danger">
                Supprimer cette activité
              </summary>
              <form action={deleteExtra} className="mt-3">
                <input type="hidden" name="overrideId" value={o.overrideId ?? ""} />
                <input type="hidden" name="semaine" value={semaine} />
                <input type="hidden" name="confirme" value="oui" />
                <p className="mb-3 max-w-md text-sm text-mist">
                  <strong className="text-ink">
                    {fiche.photos.length} photo{fiche.photos.length > 1 ? "s" : ""} {
                      fiche.photos.length > 1 ? "sont attachées" : "est attachée"
                    } à cette séance.
                  </strong>{" "}
                  {fiche.photos.length > 1 ? "Elles partiront" : "Elle partira"} avec elle, sans
                  retour possible. Voulez-vous vraiment supprimer ?
                </p>
                <BoutonEnvoi
                  className="rounded-full border border-danger/50 px-4 py-2 text-xs text-danger transition hover:bg-danger/10"
                  enCours="Suppression…"
                >
                  Supprimer malgré les photos
                </BoutonEnvoi>
              </form>
            </details>
          ) : (
            <form action={deleteExtra} className="rounded-lg border border-gold/20 p-4">
              <input type="hidden" name="overrideId" value={o.overrideId ?? ""} />
              <input type="hidden" name="semaine" value={semaine} />
              <p className="mb-3 text-sm text-mist">
                Cette activité n&apos;existe que ce jour-là. La supprimer ne laisse aucune trace.
              </p>
              <BoutonEnvoi
                className="rounded-full border border-danger/50 px-4 py-2 text-xs text-danger transition hover:bg-danger/10"
                enCours="Suppression…"
              >
                Supprimer cette activité
              </BoutonEnvoi>
            </form>
          )}
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {o.overrideId && (
            <form
              action={restoreOccurrence}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gold/25 bg-gold/5 p-4"
            >
              <input type="hidden" name="slotId" value={o.slotId ?? ""} />
              <input type="hidden" name="date" value={o.date} />
              <p className="text-sm text-mist">
                Cette séance porte une exception pour le {o.date.slice(8)}/{o.date.slice(5, 7)}.
              </p>
              <BoutonEnvoi
                className="rounded-full border border-gold/50 px-4 py-2 text-xs text-gold-light transition hover:bg-gold/10"
                enCours="Rétablissement…"
              >
                Rétablir la séance d&apos;origine
              </BoutonEnvoi>
            </form>
          )}

          {!o.cancelled && (
            <details className="rounded-lg border border-gold/20 p-4">
              <summary className="cursor-pointer text-sm text-gold-light">
                Annuler cette séance, cette semaine seulement
              </summary>
              <form action={cancelOccurrence} className="mt-3 flex flex-wrap items-end gap-3">
                <input type="hidden" name="slotId" value={o.slotId ?? ""} />
                <input type="hidden" name="date" value={o.date} />
                <label className="min-w-60 flex-1">
                  <span className={etiquette}>Motif (facultatif, affiché aux visiteurs)</span>
                  <input name="reason" className={champ} placeholder="Serveur en maintenance" />
                </label>
                <BoutonEnvoi
                  className="rounded-full border border-danger/50 px-4 py-2 text-xs text-danger transition hover:bg-danger/10"
                  enCours="Annulation…"
                >
                  Annuler la séance
                </BoutonEnvoi>
              </form>
            </details>
          )}

          <details className="rounded-lg border border-gold/20 p-4">
            <summary className="cursor-pointer text-sm text-gold-light">
              Modifier cette séance, cette semaine seulement
            </summary>
            <form action={replaceOccurrence} className="mt-3 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="slotId" value={o.slotId ?? ""} />
              <input type="hidden" name="date" value={o.date} />
              {/* Les champs portent les valeurs ACTUELLES de la séance, et non
                  une simple indication grise. Sans cela, modifier une seconde
                  fois la même séance jetait la première modification : le
                  formulaire repartait vide, et un champ vide vaut « reprendre
                  la valeur du créneau récurrent ». Corriger l'heure d'un
                  « Concours interne » le faisait redevenir « Dressage ».
                  Maintenant vider un champ reste possible — c'est le seul moyen
                  de ramener ce champ au programme récurrent — mais c'est un
                  geste qu'on fait exprès. */}
              <p className="text-[11px] text-mist sm:col-span-2">
                Ces champs montrent ce que la séance vaut aujourd&apos;hui. Un champ vidé reprend
                la valeur du créneau récurrent. Les semaines suivantes ne sont pas touchées.
              </p>
              <label>
                <span className={etiquette}>Activité</span>
                <input name="title" className={champ} defaultValue={o.title} />
              </label>
              <label>
                <span className={etiquette}>Catégorie</span>
                <select name="category" defaultValue={o.category} className={champ}>
                  {/* L'équivalent, pour une liste, du champ qu'on vide : sans
                      cette option la catégorie ne pouvait plus redevenir nulle,
                      donc plus jamais suivre le créneau — alors que le titre,
                      les heures et la description, eux, se vident encore. */}
                  <option value="" className="bg-night-deep">
                    Suivre le créneau récurrent ({cat.label})
                  </option>
                  <OptionsCategorie />
                </select>
              </label>
              <label>
                <span className={etiquette}>Début</span>
                <input name="startTime" type="time" defaultValue={o.startTime} className={champ} />
              </label>
              <label>
                <span className={etiquette}>Fin</span>
                <input name="endTime" type="time" defaultValue={o.endTime ?? ""} className={champ} />
              </label>
              <label className="sm:col-span-2">
                <span className={etiquette}>Description</span>
                <textarea
                  name="description"
                  rows={2}
                  defaultValue={o.description ?? ""}
                  className={champ}
                />
              </label>
              <ChoixMention mentions={o.mentions} repli="creneau" />
              <BoutonEnvoi className="qp-btn qp-btn--solid !px-5 !py-2 sm:col-span-2">
                Appliquer à cette semaine
              </BoutonEnvoi>
            </form>
          </details>
        </div>
      )}

      <CompteRendu o={o} semaine={semaine} fiche={fiche} photosRefusees={photosRefusees} />
    </section>
  );
}

/* ─── Panneau : ajouter une activité un jour donné ────────────────────────── */

export function PanneauAjout({
  date,
  semaine,
  heure,
  erreur,
}: {
  date: string;
  semaine: string;
  /** Heure cliquée dans la grille, pré-remplie dans le formulaire. */
  heure?: string;
  /** Motif d'un refus du formulaire, remonté par l'URL. */
  erreur?: string;
}) {
  return (
    <section id="panneau" tabIndex={-1} className="mt-8 scroll-mt-6 rounded-xl border border-gold/30 bg-night-deep/40 p-6 outline-none">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="qp-overline">{jourLisible(date)}</p>
          <h2 className="qp-title text-2xl text-ink">Ajouter une activité</h2>
        </div>
        <Link
          href={`/admin/emploi-du-temps?semaine=${semaine}`}
          scroll={false}
          className="qp-btn !px-4 !py-1.5 !text-xs"
        >
          Fermer
        </Link>
      </header>

      <Refus erreur={erreur} />

      <form action={addOccurrence} className="mt-5 grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="date" value={date} />
        <input type="hidden" name="semaine" value={semaine} />
        <p className="text-[11px] text-mist sm:col-span-2">
          Ajout ponctuel : il n&apos;apparaîtra que ce jour-là et ne crée aucune répétition. Pour
          une activité qui revient chaque semaine, utilisez le programme récurrent, en bas de
          cette page.
        </p>
        <label>
          <span className={etiquette}>Activité *</span>
          <input name="title" required className={champ} />
        </label>
        <label>
          <span className={etiquette}>Catégorie</span>
          <select name="category" defaultValue="autre" className={champ}>
            <OptionsCategorie />
          </select>
        </label>
        <label>
          <span className={etiquette}>Début *</span>
          <input name="startTime" type="time" required defaultValue={heure} className={champ} />
        </label>
        <label>
          <span className={etiquette}>Fin</span>
          <input name="endTime" type="time" className={champ} />
        </label>
        <label className="sm:col-span-2">
          <span className={etiquette}>Description</span>
          <textarea name="description" rows={2} className={champ} />
        </label>
        <ChoixMention repli="site" />
        <BoutonEnvoi className="qp-btn qp-btn--solid !px-5 !py-2 sm:col-span-2">Ajouter</BoutonEnvoi>
      </form>
    </section>
  );
}
