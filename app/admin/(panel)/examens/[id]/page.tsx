import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/permissions";
import { aujourdHuiIci } from "@/lib/dates";
import { GrilleExamen } from "@/components/admin/GrilleExamen";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { AVERTISSEMENTS_ROLES } from "@/lib/discord/niveaux-messages";
import {
  APPRECIATIONS,
  bilanDeLaGrille,
  formaterNote,
  libelleDuNiveauExamine,
  libelleDuResultat,
} from "@/lib/examens/core";
import { dateEnToutesLettres, nomAltere, nomImprimable } from "@/lib/examens/diplome-modele";
import { MESSAGES_ERREUR, MESSAGES_OK } from "@/lib/examens/messages";
import { examenComplet } from "@/lib/examens/queries";
import { messageDe } from "@/lib/messages";
import {
  completerUneGrille,
  envoyerUnDiplome,
  rouvrirUnExamen,
  supprimerUnExamen,
} from "../actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Examen" };

/** Une empreinte courte des valeurs enregistrées : la clé qui remonte le formulaire quand elles changent. */
function empreinte(texte: string): string {
  let h = 5381;
  for (let i = 0; i < texte.length; i++) h = ((h << 5) + h + texte.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export default async function ExamenPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; roles?: string }>;
}) {
  await requirePermission("examens");
  const { id: brut } = await params;
  const id = Number(brut);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const { ok, erreur, roles } = await searchParams;

  const e = await examenComplet(id);
  if (!e) notFound();

  const message = messageDe(MESSAGES_OK, ok);
  const refus = messageDe(MESSAGES_ERREUR, erreur);
  const avertissementRoles = messageDe(AVERTISSEMENTS_ROLES, roles);
  const verrouille = e.validatedAt !== null;
  const bilan = bilanDeLaGrille(e.lignes);
  const niveauLibelle = libelleDuNiveauExamine(e.level);

  const cle = empreinte(
    JSON.stringify([
      e.updatedAt.toISOString(),
      e.examDate,
      e.evaluator,
      e.horse,
      e.place,
      e.observations,
      e.manualNoteTenths,
      e.result,
      e.lignes.map((l) => [l.id, l.rating]),
    ]),
  );

  const noteAffichee = e.withGrid
    ? bilan.noteSur20 === null
      ? "—"
      : formaterNote(bilan.noteSur20)
    : e.manualNoteTenths === null
      ? null
      : formaterNote(e.manualNoteTenths / 10);

  return (
    <div>
      <Link href="/admin/examens" className="text-xs text-or-deep underline">
        ← Les examens
      </Link>
      <p className="qp-overline mt-4 mb-1">
        Niveau {niveauLibelle} · {dateEnToutesLettres(e.examDate)}
      </p>
      <h1 className="qp-title text-4xl text-ink">{e.fiche.nom}</h1>
      <p className="mt-2 text-sm text-ink/70">
        {libelleDuResultat(e.result)}
        {noteAffichee ? ` · ${noteAffichee}/20` : ""}
        {!e.withGrid ? " · examen repris sans grille" : ""}
      </p>

      {message && (
        <p role="status" className="mt-6 max-w-4xl rounded border border-or/30 bg-nacre px-4 py-3 text-sm text-ink">
          {message}
        </p>
      )}
      {refus && (
        <p role="alert" className="mt-6 max-w-4xl rounded border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-ink">
          {refus}
        </p>
      )}
      {avertissementRoles && (
        <p role="alert" className="mt-4 max-w-4xl rounded border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-ink">
          {avertissementRoles}
        </p>
      )}

      {verrouille ? (
        <div className="mt-8 max-w-4xl space-y-8">
          <section className="qp-card p-6" aria-labelledby="titre-diplome">
            <h2 id="titre-diplome" className="qp-title text-2xl text-ink">
              Diplôme
            </h2>
            <p className="mt-2 text-sm text-ink/70">
              Validé le {dateEnToutesLettres(aujourdHuiIci(e.validatedAt!))}.{" "}
              {e.diplomaSentAt && e.envoiReserve
                ? `Un envoi a été lancé le ${dateEnToutesLettres(aujourdHuiIci(e.diplomaSentAt))} sans être confirmé (interrompu, ou encore en route) : vérifiez le salon des diplômes ; s'il n'y est pas, cochez « Renvoyer ».`
                : e.diplomaSentAt
                  ? `Diplôme envoyé dans le salon le ${dateEnToutesLettres(aujourdHuiIci(e.diplomaSentAt))}.`
                  : "Le diplôme n'a pas encore été envoyé."}
            </p>
            {nomImprimable(e.fiche.nom) === "" ? (
              <p role="alert" className="mt-3 text-sm text-danger">
                Le nom de la fiche ne contient aucune lettre que la police du diplôme sait dessiner : le diplôme ne
                peut pas être envoyé. Corrigez le nom de la fiche.
              </p>
            ) : nomAltere(e.fiche.nom) ? (
              <p role="status" className="mt-3 text-sm text-ink/80">
                Le nom de la fiche s&apos;imprimera « {nomImprimable(e.fiche.nom)} » : la police du diplôme n&apos;a pas
                toutes ses lettres. Vérifiez l&apos;aperçu avant d&apos;envoyer.
              </p>
            ) : null}
            {nomImprimable(e.fiche.nom) !== "" && (
            <>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <a href={`/admin/examens/${e.id}/diplome`} target="_blank" rel="noreferrer" className="qp-btn">
                Voir le diplôme
              </a>
              <a href={`/admin/examens/${e.id}/diplome?telecharger=1`} className="text-sm text-or-deep underline">
                Télécharger
              </a>
            </div>
            <form action={envoyerUnDiplome} className="mt-6 space-y-3">
              <input type="hidden" name="id" value={e.id} />
              {e.diplomaSentAt && (
                <label className="flex items-center gap-2 text-sm text-ink/80">
                  <input type="checkbox" name="renvoi" value="oui" className="h-4 w-4 accent-or" />
                  Renvoyer (le diplôme est déjà dans le salon : cela en posterait un second)
                </label>
              )}
              <BoutonEnvoi className="qp-btn qp-btn--solid" enCours="Envoi…">
                {e.diplomaSentAt ? "Renvoyer le diplôme sur Discord" : "Envoyer le diplôme sur Discord"}
              </BoutonEnvoi>
              <p className="text-xs text-greypearl">
                Le bot poste le diplôme dans le salon des diplômes et mentionne la membre
                {e.fiche.discordUserId ? "." : " — mais sa fiche n'a pas de compte Discord relié : l'envoi sera refusé."}
              </p>
            </form>
            </>
            )}
          </section>

          <section aria-labelledby="titre-grille">
            <h2 id="titre-grille" className="qp-title text-2xl text-ink">
              {e.withGrid ? "La grille" : "Détail"}
            </h2>
            {e.withGrid ? (
              <ul className="mt-4">
                {e.lignes.map((l) => (
                  <li key={l.id} className="flex items-baseline justify-between gap-4 border-b border-or/10 py-2 text-sm">
                    <span className="text-ink">{l.label}</span>
                    <span className="text-ink/70">
                      {APPRECIATIONS.find((a) => a.id === l.rating)?.libelle ?? "Non noté"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-ink/70">Examen passé avant le site : pas de grille.</p>
            )}
            <dl className="mt-6 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
              <div><dt className="text-greypearl">Évaluatrice</dt><dd>{e.evaluator ?? "—"}</dd></div>
              <div><dt className="text-greypearl">Cheval</dt><dd>{e.horse ?? "—"}</dd></div>
              <div><dt className="text-greypearl">Lieu</dt><dd>{e.place ?? "—"}</dd></div>
            </dl>
            {e.observations && <p className="mt-4 whitespace-pre-line text-sm text-ink/80">{e.observations}</p>}
          </section>

          <form action={rouvrirUnExamen}>
            <input type="hidden" name="id" value={e.id} />
            <BoutonEnvoi className="text-sm text-or-deep underline" enCours="Réouverture…">
              Rouvrir l&apos;examen
            </BoutonEnvoi>
            <p className="mt-1 text-xs text-greypearl">
              Le rouvrir permet de corriger les notes ; il ne baisse pas le niveau de la fiche.
            </p>
          </form>
        </div>
      ) : (
        <>
          <GrilleExamen
            key={cle}
            id={e.id}
            lignes={e.lignes.map((l) => ({ id: l.id, label: l.label, kind: l.kind, rating: l.rating }))}
            avecGrille={e.withGrid}
            aujourdHui={aujourdHuiIci()}
            valeurs={{
              date: e.examDate,
              evaluatrice: e.evaluator ?? "",
              cheval: e.horse ?? "",
              lieu: e.place ?? "",
              observations: e.observations ?? "",
              noteManuelle: e.manualNoteTenths === null ? "" : formaterNote(e.manualNoteTenths / 10),
              resultat: e.result,
            }}
          />

          <div className="mt-10 flex max-w-4xl flex-wrap items-start gap-x-10 gap-y-6 border-t border-or/20 pt-6">
            {e.withGrid && (
              <form action={completerUneGrille}>
                <input type="hidden" name="id" value={e.id} />
                <BoutonEnvoi className="text-sm text-or-deep underline" enCours="Mise à jour…">
                  Ajouter les lignes ajoutées depuis au Dictionnaire
                </BoutonEnvoi>
                <p className="mt-1 text-xs text-greypearl">
                  La grille est une photographie : rien n&apos;y change tout seul. Ce geste recharge la page :
                  enregistrez d&apos;abord vos appréciations.
                </p>
              </form>
            )}
            <form
              action={supprimerUnExamen}
            >
              <input type="hidden" name="id" value={e.id} />
              <label className="flex items-center gap-2 text-sm text-ink/80">
                <input type="checkbox" required className="h-4 w-4 accent-or" />
                Je veux supprimer cet examen, avec toute sa grille
              </label>
              <BoutonEnvoi className="mt-2 text-sm text-danger underline" enCours="Suppression…">
                Supprimer l&apos;examen
              </BoutonEnvoi>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
