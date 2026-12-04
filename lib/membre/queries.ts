import "server-only";
import { and, asc, eq, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { staff, staffDescriptionRequests, staffPrivateInfos } from "@/lib/db/schema";
import { triOrdonne } from "@/lib/admin/ordre";
import { INFOS_PRIVEES } from "./infos";
import { avecReprise } from "./reprise";

/**
 * Lectures et écritures de l'espace membre, et de sa modération dans l'admin.
 *
 * Toutes les écritures d'un membre portent sur SA fiche, désignée par la session
 * (`exigerMembre`), jamais par un identifiant reçu du formulaire. Les erreurs ne
 * sont pas avalées : une écriture qui échoue ne doit pas s'afficher comme faite.
 *
 * Proposition et infos privées sont rattachées à la fiche ET au compte qui les a
 * écrites, et le membre ne relit que celles de SON compte. Une fiche reliée par
 * erreur au compte de quelqu'un d'autre (ou reliée à un nouveau compte) ne livre
 * donc pas ce que l'ancien titulaire avait écrit ; l'admin, elle, voit tout.
 *
 * Les présences elles-mêmes se lisent et s'écrivent par `lib/presences/queries.ts`,
 * le même module que le bot et l'admin — programme des semaines compris
 * (`programmesDesSemaines`).
 */

/* ─── Description publique ──────────────────────────────────────────────── */

export interface Proposition {
  id: number;
  texte: string;
  statut: "pending" | "rejected";
  motifRefus: string | null;
  proposeeLe: Date;
}

function versProposition(r: typeof staffDescriptionRequests.$inferSelect): Proposition {
  return {
    id: r.id,
    texte: r.text,
    statut: r.status === "rejected" ? "rejected" : "pending",
    motifRefus: r.rejectReason,
    proposeeLe: r.createdAt,
  };
}

export async function propositionDe(ficheId: number, discordUserId: string): Promise<Proposition | null> {
  const [r] = await db
    .select()
    .from(staffDescriptionRequests)
    .where(
      and(eq(staffDescriptionRequests.staffId, ficheId), eq(staffDescriptionRequests.discordUserId, discordUserId)),
    )
    .limit(1);
  return r ? versProposition(r) : null;
}

/** Levée DANS une transaction pour l'annuler : la fiche a changé de compte entre-temps. */
class LienChange extends Error {}

/**
 * Le compte relié à la fiche, relu dans la transaction et verrouillé :
 * `exigerMembre` l'a vérifié AVANT, mais une liaison corrigée entre-temps (par
 * l'admin) aurait laissé l'ancien titulaire écrire sur la fiche de la nouvelle.
 * `FOR UPDATE` et non `FOR SHARE` : MariaDB 10.11 ne connaît pas cette syntaxe
 * (erreur 1064), et chaque écriture du membre échouait.
 */
async function verifierLien(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], ficheId: number, compte: string) {
  const [fiche] = await tx
    .select({ compte: staff.discordUserId })
    .from(staff)
    .where(eq(staff.id, ficheId))
    .limit(1)
    .for("update");
  if (!fiche || fiche.compte !== compte) throw new LienChange();
}

/**
 * Remplace la proposition de la fiche par celle-ci, sous un NOUVEL identifiant :
 * l'admin qui relisait l'ancienne ne peut plus l'accepter (son identifiant n'existe
 * plus), donc jamais publier un texte qu'elle n'a pas lu.
 *
 * Rend `false` si la fiche n'est plus reliée à ce compte : rien n'est écrit.
 */
export async function proposerDescription(ficheId: number, discordUserId: string, texte: string): Promise<boolean> {
  try {
    await avecReprise(() =>
      db.transaction(async (tx) => {
        // Par la FICHE (index unique), puis la ligne, puis la fiche elle-même :
        // l'ordre que prend aussi `accepterProposition`. Deux ordres différents
        // s'attendaient l'un l'autre.
        await tx.delete(staffDescriptionRequests).where(eq(staffDescriptionRequests.staffId, ficheId));
        await verifierLien(tx, ficheId, discordUserId);
        await tx
          .insert(staffDescriptionRequests)
          .values({ staffId: ficheId, discordUserId, text: texte, status: "pending" });
      }),
    );
    return true;
  } catch (e) {
    if (e instanceof LienChange) return false;
    throw e;
  }
}

/**
 * Retire LA proposition affichée (`id`), si elle est EN ATTENTE et que CE compte
 * l'a faite. Rend `false` si rien n'a été retiré : déjà retirée, publiée ou refusée
 * — ou remplacée depuis un autre onglet, qu'on ne retire pas sans l'avoir vue. Une
 * proposition refusée ne se retire pas d'ici : on effacerait un motif de refus que
 * le membre n'a peut-être pas lu.
 */
export async function retirerProposition(ficheId: number, discordUserId: string, id: number): Promise<boolean> {
  const [res] = await avecReprise(() =>
    db
      .delete(staffDescriptionRequests)
      .where(
        and(
          eq(staffDescriptionRequests.id, id),
          eq(staffDescriptionRequests.staffId, ficheId),
          eq(staffDescriptionRequests.discordUserId, discordUserId),
          eq(staffDescriptionRequests.status, "pending"),
        ),
      ),
  );
  return res.affectedRows > 0;
}

/**
 * Efface LE refus affiché (`id`) que CE compte a reçu, une fois lu : sans ce geste,
 * le bandeau « refusée » restait jusqu'à la proposition suivante. Rend `false` si
 * rien n'a été effacé.
 */
export async function effacerRefus(ficheId: number, discordUserId: string, id: number): Promise<boolean> {
  const [res] = await avecReprise(() =>
    db
      .delete(staffDescriptionRequests)
      .where(
        and(
          eq(staffDescriptionRequests.id, id),
          eq(staffDescriptionRequests.staffId, ficheId),
          eq(staffDescriptionRequests.discordUserId, discordUserId),
          eq(staffDescriptionRequests.status, "rejected"),
        ),
      ),
  );
  return res.affectedRows > 0;
}

export interface PropositionAModerer extends Proposition {
  ficheId: number;
  nom: string;
  grade: string;
  publiee: string | null;
  /** Le compte Discord qui l'a écrite. */
  auteur: string;
  /**
   * L'auteur est-il ENCORE le compte relié à la fiche ? Sinon, ce n'est pas la
   * titulaire actuelle qui l'a écrite : elle ne se publie pas en son nom, elle ne
   * peut que se supprimer.
   */
  auteurActuel: boolean;
  /** La fiche n'est reliée à AUCUN compte (déliée) — distinct d'un autre compte relié. */
  ficheSansCompte: boolean;
}

/**
 * À modérer : les propositions EN ATTENTE, plus celles, refusées, dont l'auteur
 * n'est plus le compte de la fiche — personne ne lira leur refus, et sans cette
 * liste rien ne permettait de les effacer. La plus ancienne d'abord.
 */
export async function propositionsAModerer(): Promise<PropositionAModerer[]> {
  const rows = await db
    .select({
      p: staffDescriptionRequests,
      nom: staff.name,
      grade: staff.role,
      publiee: staff.description,
      compteFiche: staff.discordUserId,
    })
    .from(staffDescriptionRequests)
    .innerJoin(staff, eq(staff.id, staffDescriptionRequests.staffId))
    .where(
      or(
        eq(staffDescriptionRequests.status, "pending"),
        isNull(staff.discordUserId),
        ne(staff.discordUserId, staffDescriptionRequests.discordUserId),
      ),
    )
    .orderBy(asc(staffDescriptionRequests.createdAt), asc(staffDescriptionRequests.id));
  return rows.map((r) => ({
    ...versProposition(r.p),
    ficheId: r.p.staffId,
    nom: r.nom,
    grade: r.grade,
    publiee: r.publiee,
    auteur: r.p.discordUserId,
    auteurActuel: r.compteFiche === r.p.discordUserId,
    ficheSansCompte: r.compteFiche === null,
  }));
}

export async function nombrePropositionsEnAttente(): Promise<number> {
  const [r] = await db
    .select({ c: sql<number>`count(*)` })
    .from(staffDescriptionRequests)
    .where(eq(staffDescriptionRequests.status, "pending"));
  return Number(r?.c ?? 0);
}

/**
 * Publie la proposition : la description de la fiche devient son texte (vide :
 * la description est retirée), et la proposition disparaît.
 *
 * Rend `null` si elle n'est plus en attente — remplacée par le membre, déjà
 * acceptée ou refusée par une autre administratrice. Le verrou (`FOR UPDATE`)
 * empêche deux acceptations simultanées d'écrire chacune de leur côté.
 *
 * Le verrou se prend PAR LA FICHE (index unique `staff_id`), comme le fait la
 * suppression de `proposerDescription`. Pris par l'identifiant, il verrouillait la
 * ligne avant l'index, l'ordre inverse : un membre qui proposait au même instant
 * attendait l'admin qui l'attendait (interblocage, constaté en revue).
 *
 * Refuse aussi (`auteur`) le texte d'un compte qui n'est PLUS relié à la fiche :
 * publié, il paraissait au nom de la titulaire actuelle. La fiche est verrouillée
 * le temps de la vérification, pour qu'une liaison ne change pas entre les deux.
 */
export type IssueModeration = { ok: true; ficheId: number } | { ok: false; raison: "perimee" | "auteur" };

export async function accepterProposition(id: number): Promise<IssueModeration> {
  return avecReprise(() =>
    db.transaction(async (tx) => {
      // Sans verrou : seulement pour savoir de quelle fiche il s'agit.
      const [vue] = await tx
        .select({ staffId: staffDescriptionRequests.staffId })
        .from(staffDescriptionRequests)
        .where(eq(staffDescriptionRequests.id, id))
        .limit(1);
      if (!vue) return { ok: false, raison: "perimee" } as const;
      const [p] = await tx
        .select()
        .from(staffDescriptionRequests)
        .where(eq(staffDescriptionRequests.staffId, vue.staffId))
        .limit(1)
        .for("update");
      // Relue sous verrou : c'est elle qui compte, et elle a pu changer entre-temps.
      if (!p || p.id !== id || p.status !== "pending") return { ok: false, raison: "perimee" } as const;
      const [fiche] = await tx
        .select({ compte: staff.discordUserId })
        .from(staff)
        .where(eq(staff.id, p.staffId))
        .limit(1)
        .for("update");
      if (!fiche || fiche.compte !== p.discordUserId) return { ok: false, raison: "auteur" } as const;
      await tx.update(staff).set({ description: p.text.trim() === "" ? null : p.text }).where(eq(staff.id, p.staffId));
      await tx.delete(staffDescriptionRequests).where(eq(staffDescriptionRequests.id, id));
      return { ok: true, ficheId: p.staffId } as const;
    }),
  );
}

/**
 * Supprime une proposition ORPHELINE — écrite par un compte qui n'est plus relié à
 * sa fiche. Rend `false` sinon : une proposition de la titulaire actuelle se
 * publie ou se refuse, elle ne disparaît pas sans réponse.
 */
export async function supprimerPropositionOrpheline(id: number): Promise<boolean> {
  return avecReprise(() =>
    db.transaction(async (tx) => {
      const [vue] = await tx
        .select({ staffId: staffDescriptionRequests.staffId })
        .from(staffDescriptionRequests)
        .where(eq(staffDescriptionRequests.id, id))
        .limit(1);
      if (!vue) return false;
      const [p] = await tx
        .select()
        .from(staffDescriptionRequests)
        .where(eq(staffDescriptionRequests.staffId, vue.staffId))
        .limit(1)
        .for("update");
      if (!p || p.id !== id) return false;
      const [fiche] = await tx
        .select({ compte: staff.discordUserId })
        .from(staff)
        .where(eq(staff.id, p.staffId))
        .limit(1)
        .for("update");
      if (fiche && fiche.compte === p.discordUserId) return false;
      await tx.delete(staffDescriptionRequests).where(eq(staffDescriptionRequests.id, id));
      return true;
    }),
  );
}

/**
 * Refuse la proposition en gardant son texte : le membre le retrouve dans son
 * formulaire, avec le motif, pour le retravailler.
 *
 * Mêmes vérifications, sous les mêmes verrous et dans le même ordre, que
 * `accepterProposition` : toujours en attente, et écrite par le compte ENCORE
 * relié à la fiche — sinon personne ne lirait ce refus (`auteur`), et la page
 * affirmait le contraire.
 */
export async function refuserProposition(id: number, motif: string | null): Promise<IssueModeration> {
  return avecReprise(() =>
    db.transaction(async (tx) => {
      const [vue] = await tx
        .select({ staffId: staffDescriptionRequests.staffId })
        .from(staffDescriptionRequests)
        .where(eq(staffDescriptionRequests.id, id))
        .limit(1);
      if (!vue) return { ok: false, raison: "perimee" } as const;
      const [p] = await tx
        .select()
        .from(staffDescriptionRequests)
        .where(eq(staffDescriptionRequests.staffId, vue.staffId))
        .limit(1)
        .for("update");
      if (!p || p.id !== id || p.status !== "pending") return { ok: false, raison: "perimee" } as const;
      const [fiche] = await tx
        .select({ compte: staff.discordUserId })
        .from(staff)
        .where(eq(staff.id, p.staffId))
        .limit(1)
        .for("update");
      if (!fiche || fiche.compte !== p.discordUserId) return { ok: false, raison: "auteur" } as const;
      await tx
        .update(staffDescriptionRequests)
        .set({ status: "rejected", rejectReason: motif })
        .where(eq(staffDescriptionRequests.id, id));
      return { ok: true, ficheId: p.staffId } as const;
    }),
  );
}

/* ─── Infos privées ─────────────────────────────────────────────────────── */

/** Les infos privées de la fiche que CE compte a écrites. */
export async function infosPriveesDe(ficheId: number, discordUserId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ cle: staffPrivateInfos.infoKey, valeur: staffPrivateInfos.value })
    .from(staffPrivateInfos)
    .where(and(eq(staffPrivateInfos.staffId, ficheId), eq(staffPrivateInfos.discordUserId, discordUserId)));
  return new Map(rows.map((r) => [r.cle, r.valeur]));
}

/**
 * Enregistre les infos privées d'une fiche, en une transaction : toutes ou aucune.
 * Seules les clés de `INFOS_PRIVEES` sont touchées : une info d'un champ retiré de
 * la liste reste en base, intacte.
 *
 * Une valeur vide n'efface QUE l'info écrite par ce compte : le formulaire ne lui
 * a pas montré celles d'un autre compte, et ce qu'on n'a pas vu ne s'efface pas.
 * Une valeur saisie remplace l'info, quel qu'en soit l'auteur, et la signe.
 *
 * Rend `false` si la fiche n'est plus reliée à ce compte : rien n'est écrit.
 */
export async function enregistrerInfosPrivees(
  ficheId: number,
  discordUserId: string,
  valeurs: ReadonlyMap<string, string>,
): Promise<boolean> {
  // Deux enregistrements simultanés (deux onglets) peuvent s'interbloquer sur les
  // verrous d'intervalle des infos encore absentes : la victime est rejouée.
  try {
  await avecReprise(() => db.transaction(async (tx) => {
    // La fiche D'ABORD (puis les infos) : l'ordre de `supprimerInfosOrphelines`
    // et de la suppression d'une fiche.
    await verifierLien(tx, ficheId, discordUserId);
    for (const { cle } of INFOS_PRIVEES) {
      const v = valeurs.get(cle) ?? "";
      if (v === "") {
        await tx
          .delete(staffPrivateInfos)
          .where(
            and(
              eq(staffPrivateInfos.staffId, ficheId),
              eq(staffPrivateInfos.infoKey, cle),
              eq(staffPrivateInfos.discordUserId, discordUserId),
            ),
          );
      } else {
        await tx
          .insert(staffPrivateInfos)
          .values({ staffId: ficheId, infoKey: cle, discordUserId, value: v })
          .onDuplicateKeyUpdate({ set: { value: v, discordUserId } });
      }
    }
  }));
  return true;
  } catch (e) {
    if (e instanceof LienChange) return false;
    throw e;
  }
}

export interface InfosDUneFiche {
  ficheId: number;
  nom: string;
  /** Le compte Discord qui les a écrites. */
  auteur: string;
  /** Faux : écrites par un compte qui n'est plus relié à la fiche (liaison corrigée depuis). */
  auteurActuel: boolean;
  /** La fiche n'est reliée à AUCUN compte (déliée) — distinct d'un autre compte relié. */
  ficheSansCompte: boolean;
  infos: Map<string, string>;
  modifieesLe: Date;
}

/**
 * Pour l'admin : les infos privées, une ligne par fiche ET par compte auteur, dans
 * l'ordre du site, celles de la titulaire actuelle d'abord. Regroupées par fiche
 * seule, celles d'un ancien compte se lisaient comme celles de la titulaire.
 */
export async function infosPriveesDeTous(): Promise<InfosDUneFiche[]> {
  const rows = await db
    .select({
      ficheId: staffPrivateInfos.staffId,
      nom: staff.name,
      compteFiche: staff.discordUserId,
      auteur: staffPrivateInfos.discordUserId,
      cle: staffPrivateInfos.infoKey,
      valeur: staffPrivateInfos.value,
      le: staffPrivateInfos.updatedAt,
    })
    .from(staffPrivateInfos)
    .innerJoin(staff, eq(staff.id, staffPrivateInfos.staffId))
    .orderBy(...triOrdonne(staff));
  const groupes = new Map<string, InfosDUneFiche>();
  for (const r of rows) {
    const cle = `${r.ficheId}:${r.auteur}`;
    const g = groupes.get(cle) ?? {
      ficheId: r.ficheId,
      nom: r.nom,
      auteur: r.auteur,
      auteurActuel: r.compteFiche === r.auteur,
      ficheSansCompte: r.compteFiche === null,
      infos: new Map<string, string>(),
      modifieesLe: r.le,
    };
    g.infos.set(r.cle, r.valeur);
    if (r.le > g.modifieesLe) g.modifieesLe = r.le;
    groupes.set(cle, g);
  }
  // Tri stable : l'ordre du site est gardé, la titulaire passe avant un ancien compte.
  const ordre = [...new Set([...groupes.values()].map((g) => g.ficheId))];
  return [...groupes.values()].sort(
    (a, b) => ordre.indexOf(a.ficheId) - ordre.indexOf(b.ficheId) || Number(b.auteurActuel) - Number(a.auteurActuel),
  );
}

/**
 * Supprime les infos d'une fiche écrites par un compte qui n'y est PLUS relié.
 * Rend le nombre de lignes supprimées ; 0 si ce compte est (re)devenu celui de la
 * fiche — on ne supprime jamais les infos de la titulaire actuelle d'ici.
 */
export async function supprimerInfosOrphelines(ficheId: number, auteur: string): Promise<number> {
  return avecReprise(() =>
    db.transaction(async (tx) => {
      const [fiche] = await tx
        .select({ compte: staff.discordUserId })
        .from(staff)
        .where(eq(staff.id, ficheId))
        .limit(1)
        .for("update");
      if (!fiche || fiche.compte === auteur) return 0;
      const [res] = await tx
        .delete(staffPrivateInfos)
        .where(and(eq(staffPrivateInfos.staffId, ficheId), eq(staffPrivateInfos.discordUserId, auteur)));
      return res.affectedRows;
    }),
  );
}
