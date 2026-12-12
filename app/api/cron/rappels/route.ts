import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { scheduleReminders } from "@/lib/db/schema";
import { getWeek } from "@/lib/schedule/queries";
import { addDays, maintenantIci, mondayOf } from "@/lib/dates";
import {
  annuleesDuJour,
  cleDEnvoi,
  cleDuJour,
  destinatairesDuCours,
  mentionRetenue,
  mentionsAutorisees,
  messageAucuneSeance,
  messageDuRappel,
  prochaineSeance,
  rappelsDus,
  type Destinataires,
  type MessageDiscord,
  type PresentPourRappel,
  type TypeRappel,
} from "@/lib/schedule/rappels";
import { texteDeMention } from "@/lib/schedule/mentions";
import { destinatairesParDefaut, rolesMentionnables } from "@/lib/schedule/mentions-env";
import { presencesPour } from "@/lib/presences/queries";
import { nomsDesFiches } from "@/lib/discord/depot-presences";
import { estIdDiscord } from "@/lib/discord/ids";
import { userAgent, ajouterReactions } from "@/lib/discord/reactions";
import { messageSansSecret, sansSecret } from "@/lib/discord/secret";
import { urlDuSite } from "@/lib/site";

/**
 * Rappel des cours dans Discord — déclenché de l'extérieur.
 *
 * PAS DE PROCESSUS PERMANENT, comme pour le bot : une tâche planifiée
 * appelle cette route, on décide, on poste, on s'arrête. Un `setInterval` dans
 * le processus Next serait plus court à écrire et faux : il ne survit pas à un
 * redéploiement, et se dédouble si le serveur lance plusieurs instances.
 *
 * Le SECRET est la seule défense de cette route : `proxy.ts` ne filtre que
 * `/admin/:path*`, donc l'URL est publique. Sans `CRON_SECRET` configuré, la
 * route refuse de fonctionner — jamais l'inverse.
 *
 * L'ordre des opérations compte, et c'est le cœur du fichier : on RÉSERVE le
 * rappel en base avant de l'envoyer, et on libère la réservation si l'envoi
 * échoue. L'ordre inverse (envoyer puis enregistrer) posterait deux fois si
 * l'enregistrement échouait, et deux passages simultanés de la tâche
 * posteraient deux fois tout court. Poster deux fois est le pire des deux
 * défauts : un rappel manqué se rattrape au passage suivant, un doublon dans
 * le salon ne se rattrape pas.
 *
 * La décision elle-même vit dans `lib/schedule/rappels.ts`, module pur, testé
 * par `npm run test:rappels` sans Discord ni MySQL.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DISCORD_API = "https://discord.com/api/v10";

/** Comparaison à durée constante : une égalité naïve fuit le secret. */
function memeSecret(fourni: string, attendu: string): boolean {
  const a = Buffer.from(fourni);
  const b = Buffer.from(attendu);
  // `timingSafeEqual` lève si les longueurs diffèrent : on l'écarte avant,
  // ce qui ne fuit que la longueur du secret.
  return a.length === b.length && timingSafeEqual(a, b);
}

function autorise(request: Request): boolean {
  const attendu = process.env.CRON_SECRET;
  if (!attendu) return false;

  const enTete = request.headers.get("x-cron-secret");
  if (enTete && memeSecret(enTete, attendu)) return true;

  // Repli pour les tâches planifiées du type « récupérer une URL », qui ne savent
  // pas poser d'en-tête. Moins propre — le secret passe dans les journaux du
  // serveur — donc à n'utiliser que si l'en-tête n'est pas possible.
  const requete = new URL(request.url).searchParams.get("secret");
  return Boolean(requete && memeSecret(requete, attendu));
}

/**
 * Poste dans le salon, au nom du bot.
 *
 * Le bot envoie le même encadré qu'un webhook : il n'y a pas de webhook à créer
 * pour ce salon, et le message garde le nom et l'avatar du bot, comme le panneau
 * des présences.
 *
 * `allowed_mentions` n'est pas optionnel : il n'autorise QUE la mention choisie
 * (`mentionsAutorisees`). Sans destinataire, `parse: []`, et un « @everyone »
 * glissé n'importe où ne réveille personne. (Dans l'encadré lui-même, aucune
 * mention ne notifie jamais : c'est pour cela qu'elle vit dans `content`.)
 */
async function poster(
  salon: string,
  message: MessageDiscord,
  destinataires: Destinataires | null,
): Promise<{ id: string | null; encadreSupprime: boolean; mentionIgnoree: boolean }> {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) throw new Error("DISCORD_BOT_TOKEN absent");

  const res = await fetch(`${DISCORD_API}/channels/${salon}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bot ${token}`,
      "User-Agent": userAgent(),
    },
    body: JSON.stringify({
      ...(message.content ? { content: message.content } : {}),
      embeds: message.embeds,
      allowed_mentions: mentionsAutorisees(destinataires),
    }),
  });

  if (!res.ok) {
    throw new Error(`Discord a répondu ${res.status} : ${(await res.text()).slice(0, 300)}`);
  }

  // Discord rend le message tel qu'il l'a CRÉÉ. Sans la permission « Intégrer
  // des liens » dans ce salon, il retire l'encadré en silence et répond quand
  // même 2xx : il ne reste que la mention du rôle, une notification vide. On le
  // détecte ici, faute de pouvoir l'empêcher. Une réponse illisible ne prouve
  // rien : dans le doute, on ne crie pas au loup.
  const cree = (await res.json().catch(() => null)) as {
    id?: string;
    embeds?: unknown[];
    mention_everyone?: unknown;
    mention_roles?: unknown;
  } | null;
  const encadreSupprime =
    message.embeds.length > 0 && Array.isArray(cree?.embeds) && cree.embeds.length === 0;
  // Même piège pour la mention : sans la permission « Mentionner @everyone », le
  // message part, « @everyone » s'affiche en clair, et personne n'est prévenu.
  const mentionIgnoree = !mentionRetenue(destinataires, cree);
  // L'identifiant du message créé : il faut le connaître pour y poser les réactions.
  return { id: typeof cree?.id === "string" ? cree.id : null, encadreSupprime, mentionIgnoree };
}

/**
 * L'insertion a-t-elle bute sur la contrainte d'unicite ?
 *
 * MySQL rend ER_DUP_ENTRY (1062), que mysql2 expose en `code` et `errno`.
 * Drizzle emballe parfois l'erreur, d'ou la lecture de `cause`.
 */
function estDoublon(err: unknown): boolean {
  const codes = new Set(["ER_DUP_ENTRY", "ER_DUP_KEY"]);
  for (const candidat of [err, (err as { cause?: unknown })?.cause]) {
    const e = candidat as { code?: string; errno?: number } | undefined;
    if (!e) continue;
    if (e.code && codes.has(e.code)) return true;
    if (e.errno === 1062) return true;
  }
  return false;
}

async function traiter(request: Request) {
  if (!autorise(request)) {
    // Le même refus dans les deux cas : ne pas dire à un visiteur si le secret
    // est mal configuré ou seulement mauvais.
    return NextResponse.json({ erreur: "Non autorisé." }, { status: 401 });
  }

  const salon = process.env.DISCORD_SALON_RAPPELS;
  if (!salon) {
    return NextResponse.json(
      { erreur: "DISCORD_SALON_RAPPELS n'est pas configuré." },
      { status: 503 },
    );
  }
  // Qui notifier : le choix de CHAQUE cours (créneau ou exception), à défaut le réglage
  // du site — @everyone s'il est vide (choix du club). Voir `destinatairesDuCours`.
  const parDefaut = destinatairesParDefaut();
  const roles = rolesMentionnables();
  // Le salon du panneau des présences est déjà configuré pour le bot (sous son
  // nom historique) : on le cite, on ne le redemande pas. Illisible, il serait
  // rendu « <#bidon> » en clair : on retombe sur le nom du salon, en mots.
  const brutSalon = process.env.DISCORD_SALON_ABSENCES ?? "";
  const salonPresences = estIdDiscord(brutSalon) ? brutSalon : null;
  // Rend le titre de l'encadré cliquable vers l'emploi du temps. Absente, le
  // titre reste sans lien — jamais une url vide, que Discord refuse.
  // Lue à l'exécution (voir lib/site.ts) : figée au build, elle avait donné
  // « http://localhost:3000 » au titre des rappels.
  const urlSite = urlDuSite();
  const essaiABlanc = new URL(request.url).searchParams.get("blanc") === "oui";

  const ici = maintenantIci();

  // Le rappel peut porter sur le LENDEMAIN (une séance avant 18 h s'annonce la
  // veille), qui peut tomber dans la semaine suivante. On charge donc les deux
  // semaines concernées, dédoublonnées quand c'est la même : rien ne garantit que
  // « demain » partage le lundi d'aujourd'hui.
  const lundis = [...new Set([mondayOf(ici.date), mondayOf(addDays(ici.date, 2))])];

  // Lecture STRICTE, et c'est le point le plus important de ce fichier.
  //
  // `getWeek` retombe par défaut sur une semaine vide quand la base est
  // injoignable — un repli écrit pour que la vitrine reste affichable. Ici, ce
  // repli serait lu comme « aucune séance », donc annoncé « rien de prévu
  // aujourd'hui », posté dans le salon ET enregistré comme envoyé : un mensonge
  // que plus aucun passage ne viendrait démentir. Pire si seules les exceptions
  // manquent : une séance annulée est alors annoncée comme normale.
  //
  // Se taire ne coûte rien : la fenêtre dure des heures et le passage suivant
  // arrive plus tard (dix minutes avec `*/10`, une heure avec `0 16,17`).
  let jours;
  try {
    jours = (await Promise.all(lundis.map((l) => getWeek(l, true)))).flat();
  } catch (err) {
    console.error("[rappels] emploi du temps illisible, aucun message envoyé :", err);
    return NextResponse.json(
      { erreur: "Emploi du temps illisible.", maintenant: ici },
      { status: 503 },
    );
  }

  // Les clés dont on veut savoir si un rappel est déjà parti : celles des
  // séances, ET celles des journées — un « rien ce jour-là » n'a pas
  // d'occurrence, sa clé porte le jour.
  const cles = [
    ...jours.flatMap((j) => j.occurrences).map((o) => o.key),
    ...jours.map((j) => cleDuJour(j.date)),
  ];
  const envoyes = new Set<string>();
  if (cles.length > 0) {
    const lignes = await db
      .select({ occurrenceKey: scheduleReminders.occurrenceKey, kind: scheduleReminders.kind })
      .from(scheduleReminders)
      .where(inArray(scheduleReminders.occurrenceKey, cles));
    // `cleDEnvoi` plutôt que le format recopié : deux endroits qui fabriquent
    // la même clé finissent par ne plus la fabriquer pareil.
    for (const l of lignes) envoyes.add(cleDEnvoi(l.occurrenceKey, l.kind as TypeRappel));
  }

  const dus = rappelsDus(ici, jours, envoyes);
  if (dus.length === 0) {
    return NextResponse.json({ maintenant: ici, dus: 0, envoyes: 0, essai: essaiABlanc });
  }

  // Les présences annoncées pour chaque séance à rappeler, avec le nom de la
  // fiche quand le compte est relié. Par la CLÉ de la séance (`presencesPour`) et
  // non par sa date : c'est elle que les présences désignent.
  //
  // Lecture stricte, comme la semaine, et AVANT toute réservation : un repli vide
  // posterait « Personne pour l'instant » au-dessus d'une séance où des membres
  // se sont annoncées — et le rappel, réservé, ne repartirait jamais corrigé.
  const presentsParCle = new Map<string, PresentPourRappel[]>();
  const seancesDues = dus.filter((d) => d.occurrence);
  try {
    const [noms, listes] = await Promise.all([
      nomsDesFiches(),
      Promise.all(seancesDues.map((d) => presencesPour(d.cle))),
    ]);
    seancesDues.forEach((d, k) => {
      presentsParCle.set(
        d.cle,
        listes[k].map((p) => ({ nom: noms.get(p.discordUserId) ?? p.discordUsername })),
      );
    });
  } catch (err) {
    console.error("[rappels] présences illisibles, aucun message envoyé :", err);
    return NextResponse.json(
      { erreur: "Présences illisibles.", maintenant: ici },
      { status: 503 },
    );
  }

  const rapport: {
    cle: string;
    titre: string;
    /** Qui est mentionné, en clair (`@everyone`, `<@&…>`), ou null : personne. */
    mention?: string | null;
    etat: string;
    detail?: string;
    message?: MessageDiscord;
    reactions?: { ajoutees: string[]; echecs: { emoji: string; raison: string }[] };
  }[] = [];

  for (const rappel of dus) {
    const { cle, kind, occurrence } = rappel;

    // Un cours dit lui-même qui il prévient ; un événement du site, qui n'a pas ce
    // choix, retombe sur le réglage du site.
    const destinataires = occurrence
      ? destinatairesDuCours(occurrence.mentions, parDefaut, roles)
      : null;

    const message = occurrence
      ? messageDuRappel(occurrence, ici.date, presentsParCle.get(cle) ?? [], {
          destinataires,
          salonPresences,
          urlSite,
        })
      : messageAucuneSeance(rappel.date, ici.date, {
          // Dans la fenêtre chargée : la semaine du jour et celle du surlendemain.
          prochaine: prochaineSeance(jours, rappel.date),
          // Une journée « vide » peut l'être parce qu'on a ANNULÉ : le message
          // dit alors l'annulation et son motif, plutôt que « rien de prévu »,
          // qui serait vrai et trompeur à la fois.
          annulees: annuleesDuJour(jours, rappel.date),
          salonPresences,
          urlSite,
        });

    // On ne notifie personne pour annoncer qu'il ne se passe rien : le faire
    // chaque soir apprendrait à couper les notifications du salon, et ferait
    // taire du même coup les rappels qui comptent.
    const aNotifier = destinataires;
    const titre = occurrence ? occurrence.title : `Rien le ${rappel.date}`;
    // Qui sera mentionné, en clair : un cours réglé sur un rôle retiré de la liste ne
    // prévient personne, et c'est ici qu'on le voit, pas dans le salon.
    const mention = texteDeMention(aNotifier) ?? null;

    if (essaiABlanc) {
      rapport.push({ cle, titre, mention, etat: "essai", message });
      continue;
    }

    // Réservation : l'unicité de (occurrence_key, kind) fait que deux passages
    // simultanés ne peuvent pas réserver le même rappel.
    try {
      await db.insert(scheduleReminders).values({ occurrenceKey: cle, kind });
    } catch (err) {
      // On distingue les deux échecs, sinon ils se confondent : une collision
      // d'unicité est le fonctionnement normal — un autre passage a pris le
      // rappel — alors que tout le reste est une panne qu'il faut voir. Les
      // traiter pareil affichait « déjà réservé » devant une table vide, ce qui
      // envoie chercher un doublon qui n'existe pas.
      if (estDoublon(err)) {
        rapport.push({ cle, titre, etat: "deja-reserve" });
      } else {
        console.error("[rappels] réservation impossible :", cle, err);
        rapport.push({
          cle,
          titre,
          etat: "echec-reservation",
          detail: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }

    // Initialisé à « rien posté » : si l'envoi échoue, les réactions ne partent pas.
    let envoi: { id: string | null; encadreSupprime: boolean; mentionIgnoree: boolean } = {
      id: null,
      encadreSupprime: false,
      mentionIgnoree: false,
    };
    try {
      envoi = await poster(salon, message, aNotifier);
      const { encadreSupprime, mentionIgnoree } = envoi;
      if (mentionIgnoree && !encadreSupprime) {
        // Posté, mais personne n'a été prévenu. Même règle que pour l'encadré : on
        // garde la réservation (reposter doublerait le message) et on le dit fort.
        console.error(
          "[rappels] Discord n'a pas notifié la mention : il manque au bot la permission « Mentionner @everyone, @here et tous les rôles » dans ce salon.",
          cle,
        );
        rapport.push({
          cle,
          titre,
          mention,
          etat: "envoye-sans-mention",
          detail: "Accorder au bot la permission « Mentionner @everyone, @here et tous les rôles » dans le salon des rappels.",
        });
      } else if (encadreSupprime) {
        // Le message EST posté : on garde la réservation, reposter ne ferait
        // qu'ajouter une seconde notification vide. On le dit fort, pour que ce
        // soit vu — c'est une permission à accorder, pas un bug à attendre.
        console.error(
          "[rappels] Discord a supprimé l'encadré : le bot n'a pas la permission « Intégrer des liens » dans ce salon.",
          cle,
        );
        rapport.push({
          cle,
          titre,
          mention,
          etat: "envoye-sans-encadre",
          detail:
            "Accorder au bot la permission « Intégrer des liens » dans le salon des rappels." +
            (mentionIgnoree
              ? " Et « Mentionner @everyone, @here et tous les rôles » : personne n'a été prévenu."
              : ""),
        });
      } else {
        rapport.push({ cle, titre, mention, etat: "envoye" });
      }
    } catch (err) {
      // L'envoi a échoué : on rend la réservation, sinon ce rappel serait perdu
      // pour de bon alors que le passage suivant pourrait le rattraper.
      // Le couple, et pas seulement la clé : `kind` accueille plusieurs sortes
      // de rappel, et effacer toute la clé ferait repartir un rappel déjà posté.
      await db
        .delete(scheduleReminders)
        .where(
          and(eq(scheduleReminders.occurrenceKey, cle), eq(scheduleReminders.kind, kind)),
        );
      // Une exception de `fetch` peut CITER le jeton (en-tête invalide) : masqué dans le journal ET le rapport.
      console.error("[rappels] envoi impossible :", cle, sansSecret(String(err instanceof Error ? (err.stack ?? err.message) : err), process.env.DISCORD_BOT_TOKEN));
      rapport.push({
        cle,
        titre,
        etat: "echec",
        detail: messageSansSecret(err, process.env.DISCORD_BOT_TOKEN),
      });
    }

    // Les réactions, APRÈS l'envoi et HORS de son `try`.
    //
    // Le rappel est posté et réservé : plus rien ici ne doit pouvoir rendre la
    // réservation. Un refus de permission qui atteindrait le `catch` de l'envoi
    // ferait reposter le message entier au passage suivant — une permission
    // manquante produirait des doublons. `ajouterReactions` ne lève jamais ;
    // ses échecs vont au rapport et au journal.
    //
    // Pas de réactions sous un encadré supprimé : la question de présence n'y
    // est plus, des ✅ ❌ ❓ sous une simple mention ne voudraient rien dire.
    const dernier = rapport[rapport.length - 1];
    const token = process.env.DISCORD_BOT_TOKEN;
    const reactionsAttendues =
      dernier?.cle === cle && dernier.etat === "envoye" && Boolean(message.reactions?.length);

    if (reactionsAttendues && message.reactions && !envoi.id) {
      // Le message est posté mais Discord n'a pas rendu son identifiant lisible :
      // on ne peut pas y réagir. Rien de grave — le rappel est là — mais la phrase
      // annonce des réactions absentes, et il faut que ce soit visible.
      dernier.reactions = {
        ajoutees: [],
        echecs: message.reactions.map((emoji) => ({
          emoji,
          raison: "identifiant du message absent de la réponse de Discord",
        })),
      };
      console.error("[rappels] message posté sans identifiant lisible, réactions non posées :", cle);
    }

    if (reactionsAttendues && message.reactions && envoi.id && token) {
      const reactions = await ajouterReactions(
        { salon, messageId: envoi.id, token },
        message.reactions,
      );
      dernier.reactions = reactions;
      if (reactions.echecs.length > 0) {
        console.error(
          "[rappels] réactions non posées — vérifier « Ajouter des réactions » et « Voir les anciens messages » pour le bot :",
          cle,
          reactions.echecs,
        );
      }
    }
  }

  return NextResponse.json({
    maintenant: ici,
    dus: dus.length,
    envoyes: rapport.filter((r) => r.etat === "envoye").length,
    essai: essaiABlanc,
    rapport,
  });
}

/** POST est la bonne méthode : l'appel a des effets. */
export async function POST(request: Request) {
  return traiter(request);
}

/**
 * GET est accepté parce que les tâches planifiées du type « récupérer une URL » ne
 * savent faire que cela. Même secret, mêmes effets.
 */
export async function GET(request: Request) {
  return traiter(request);
}
