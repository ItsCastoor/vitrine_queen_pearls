<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

---

# AGENTS.md — Vitrine Queen Pearls

> Règles **opérationnelles** pour tout agent (ou humain) qui contribue au code.
> Pour le contexte projet, charte graphique, schéma BDD : voir [`context.md`](./context.md).
> Pour démarrer le projet : voir [`README.md`](./README.md).

## Stack en un coup d'œil
- **Next.js 16.2** App Router · React 19 · TypeScript strict · Tailwind 4
- **Drizzle ORM** + `mysql2` → MySQL distant via **tunnel SSH** sur `127.0.0.1:3307`
- **Auth admin** unique : `iron-session` (cookie) + `bcryptjs`
- **Uploads** : disque local dans `public/uploads/<categorie>/`
- **Aucun utilisateur public.** Le site est une vitrine + un CMS admin.

## Commandes utiles
| But                              | Commande              |
|----------------------------------|-----------------------|
| Dev server                       | `npm run dev`         |
| Build production                 | `npm run build`       |
| Start production                 | `npm run start`       |
| Lint                             | `npm run lint`        |
| Générer migration Drizzle        | `npm run db:generate` |
| Pousser le schéma (dev rapide)   | `npm run db:push`     |
| Appliquer migrations             | `npm run db:migrate`  |
| Seed du compte admin initial     | `npm run db:seed`     |
| Créer la table des formulaires   | `npm run db:setup-forms` |
| Installer planning, présences, espace membre (additif, rejouable) | `npm run db:setup-planning` |
| Accorder les nouveaux modules au Superadmin | `npm run db:sync-permissions` |
| Déclarer les commandes du bot    | `npm run discord:commands` |
| Un passage de la tâche des rappels (`-- --blanc` : à blanc) | `npm run rappels:appeler` |
| Tests sans base (planning, présences, bot, rappels, espace, fiches, ordre) | `npm run test:schedule` · `test:presences` · `test:discord` · `test:rappels` · `test:espace` · `test:fiches` · `test:ordre` |

Avant `db:*` ou `dev` : **ouvrir le tunnel SSH** (voir README).

## Règles Next.js 16 (à respecter strictement)
1. **`params` et `searchParams` sont async** :
   ```tsx
   // app/journal/[slug]/page.tsx
   export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
     const { slug } = await params
     // ...
   }
   ```
2. **Server Components par défaut.** Ajouter `"use client"` uniquement quand strictement nécessaire (interactivité, hooks React, événements DOM).
3. **Mutations = Server Actions** (`"use server"` en tête de fichier ou de fonction) ou **Route Handlers** (`app/api/.../route.ts`).
   Jamais d'appel BDD depuis un Client Component.
4. **Cookies / headers** : `import { cookies, headers } from "next/headers"` — ces APIs sont **async**, toujours `await`.
5. **Données** : préférer `fetch` côté serveur ou requêtes Drizzle directes dans le Server Component. Mettre en cache via `revalidate` ou `revalidatePath` après mutation.
6. **Images** : `next/image` pour tout contenu (sauf SVG décoratif inline).
7. **Polices** : `next/font/google` chargées dans `app/layout.tsx`.
8. **Métadonnées** : `export const metadata` ou `generateMetadata` (async) dans chaque page.
9. **Doc de référence locale** : `node_modules/next/dist/docs/` — consulter avant toute API douteuse.

## Structure du repo (cible)
```
app/
  layout.tsx                # nav + footer luxe, polices, metadata globales
  page.tsx                  # Accueil
  <route>/page.tsx          # pages publiques (cf. context.md §3)
  admin/
    layout.tsx              # garde session + chrome admin
    login/page.tsx
    page.tsx                # dashboard
    <ressource>/...         # CRUD
  api/
    admin/
      login/route.ts
      logout/route.ts
      upload/route.ts
lib/
  db/
    client.ts               # pool mysql2 + drizzle()
    schema.ts               # toutes les tables
    migrations/             # générées par drizzle-kit
  auth/
    session.ts              # iron-session helpers (getSession, requireAdmin)
    password.ts             # bcrypt hash/compare
  uploads.ts                # validation + écriture disque
  validation/               # schémas zod par ressource
scripts/
  seed-admin.ts             # crée l'admin depuis ADMIN_BOOTSTRAP_*
middleware.ts               # protège /admin/** (Next 16 : fichier `proxy.ts`)
drizzle.config.ts
.env.example
context.md
AGENTS.md
README.md
```

Alias d'import : `@/*` (à configurer dans `tsconfig.json` si pas déjà fait).

## Charte graphique condensée
- Palette : nacré `#FDFBF7`, rose poudré `#F3D9DC`, rose perle `#E8B4BC`, doré `#C9A66B`, doré profond `#A8854A`, texte `#1B1B1B`.
- Polices : *Cormorant Garamond* (serif, titres) + *Geist Sans* (corps).
- Effets : grain subtil, séparateurs perle SVG, boutons outline doré, animations douces (`fade-in-up`).
- **Ne pas faire** : néon, gradients agressifs, ombres dures, blocs de texte denses sans respiration.
- Détails complets dans `context.md` §2.

## Emploi du temps
- Deux niveaux, et c'est ce qui permet de modifier une semaine sans toucher aux suivantes : `schedule_slots` porte le programme récurrent, `schedule_overrides` les exceptions datées (`cancel`, `replace`, `add`).
- **Ne jamais modifier un créneau récurrent pour corriger une seule semaine** — poser une exception. C'est toute la raison d'être du modèle.
- La résolution vit dans `lib/schedule/core.ts`, **module pur** : aucune dépendance à la base ni à Next, donc testable seul. `npm run test:schedule` couvre récurrence, intervalles, exceptions et changements d'heure. **Le lancer après toute modification de ce fichier.**
- Les horaires sont des chaînes `HH:MM` et les dates des chaînes `YYYY-MM-DD`, en `mode: "string"` côté Drizzle. Toute l'arithmétique se fait en UTC : passer par l'heure locale décale d'un jour deux fois par an.
- Les colonnes `date` de MySQL doivent rester en `mode: "string"`, sinon la logique reçoit des `Date` et le fuseau du serveur se réintroduit.
- Schéma : `npm run db:setup-schedule` (additif et rejouable), jamais `db:push` sur une base déjà installée (voir « Installer une base neuve »). Le script n'amorce AUCUN créneau sans `-- --amorcer` : le programme se saisit dans l'admin.
- **Tout paramètre de semaine venu d'une URL passe par `lundiDemande()`**, jamais par un simple test de forme. « 2026-13-45 » a la bonne forme, ne désigne aucun jour, et faisait lever `mondayOf` hors de tout `catch` : le visiteur recevait la page d'erreur pleine page (HTTP 500 constaté en production). `estDateISO()` seule ne suffit pas non plus — elle accepte « 0000-01-01 », dont le lundi vaut « -000001-12 », et « 9999-12-31 », dont la semaine finit en « +010000-01 ».
- Les lectures de l'emploi du temps **dégradent** plutôt que de lever : `safe()` dans `queries.ts`, un `try/catch` journalisé dans `fichesDe()`. Les tables de photos s'installent par un script à part, donc elles peuvent manquer sur un serveur à jour du code. Une photo introuvable ne justifie pas d'emporter la page. Les **écritures**, elles, ne dégradent pas.
- La fin effective d'une séance se lit par `finEnMinutes()` (dans `core.ts`, car les bornes de la grille s'en servent aussi) : une fin antérieure au début signifie **minuit franchi**, et une durée négative faisait croire un couloir libre, laissant deux cartes se recouvrir. Les bornes comptent les fins autant que les débuts, sinon une séance longue est tronquée et sa hauteur ment sur sa durée.
- **Détail d'une séance** : le texte est la **description** de l'occurrence — celle du créneau vaut pour toutes les semaines, celle d'une exception `replace` pour un jour précis. Il n'existe **pas** de second champ de texte : deux endroits pour écrire la même chose finissent par se contredire. Seules les photos ont leur propre table, clefée sur `Occurrence.key`, qui ne bouge ni à l'annulation, ni à la modification, ni au rétablissement. Ne jamais enregistrer `overrideId` pour un créneau récurrent — ce champ désigne l'exception, que `effacerException()` supprime et réinsère à chaque geste.
- Rien ne voyage avec les fichiers photo. `bodySizeLimit` est un plafond de requête entière : un lot trop lourd est rejeté par Next *avant* d'entrer dans la Server Action, donc hors de portée de tout `try/catch`. Tout ce qui partirait avec serait perdu.
- **Le programme récurrent n'a pas d'historique.** Changer le jour ou la répétition d'un créneau recalcule aussi les semaines passées : la séance y apparaît un jour où elle n'a pas eu lieu, et les photos posées dessus cessent d'être trouvables, puisque leur clé est `slot-<id>-<date>`. Rien n'est perdu — remettre le jour d'origine les fait revenir — mais rien ne le dit non plus : c'est l'aide du champ « Jour » qui le dit, et il faut qu'elle continue de le dire. Le geste juste pour déplacer durablement une activité est « Jusqu'au » sur l'ancien créneau + un nouveau créneau.
- **Une fiche sans photo ne doit pas exister.** Elle ne porte rien d'autre, et une ligne vide mentait de trois façons : le panneau refusait la suppression de l'activité en parlant de « ses 0 photo », le garde-fou la comptait, et une fiche masquée devenue vide gardait son `is_published = 0` en perdant son interrupteur. D'où les deux règles : `enregistrerFiche()` seulement s'il y a au moins une photo à écrire, et `supprimerPhoto()` efface la fiche quand c'était la dernière.
- `npm run db:clean-reports` fait respecter cet invariant en base, et `-- --verifier` se contente de le contrôler sans rien écrire. Il **refuse** de supprimer une ligne qui porte encore du texte dans `title` ou `content` : ces colonnes sont dormantes, mais une version antérieure y a écrit des comptes rendus, et les effacer détruirait le seul exemplaire d'un texte que plus aucun écran n'affiche. Il n'est pas dans `setup-reports.ts` à dessein : le contrat de ce script est d'être additif et de ne jamais rien détruire.
- **Une fiche ne survit pas à l'occurrence qu'elle décrit.** `deleteExtra` le fait pour les activités ponctuelles (avec confirmation), `deleteResource` pour les événements. Sans cela la fiche reste en base, invisible — et InnoDB ne persistant son compteur auto-incrément que depuis MySQL 8.0, elle peut se recoller à un futur événement qui n'a rien à voir.
- **Le garde-fou du panneau et celui de l'action doivent compter la MêME chose.** Le panneau montre la demande de confirmation quand il compte des photos ; `deleteExtra` compte donc des photos (`nbPhotosDeLException`), pas des fiches. Les désaccorder rendait l'activité insupprimable en silence : le panneau rendait le bouton ordinaire, l'action le refusait en redirigeant vers le même écran, et aucun bouton visible ne portait plus `confirme=oui`.
- **Une action qui réussit doit repartir sur une URL propre.** Une Server Action sans `redirect()` re-rend la MÊME URL : un `erreur=` posé par un refus précédent survit à la correction, et l'écran annonce « Rien n'a été enregistré » au-dessus d'un titre qui vient d'être écrit.
- **Une liste doit garder l'équivalent du champ qu'on vide.** Le `select` de catégorie du formulaire « cette semaine seulement » porte une option vide « Suivre le créneau récurrent » : sans elle la colonne ne pouvait plus jamais redevenir nulle, alors que le titre, les heures et la description, eux, se vident encore.
- **Le panneau d'une séance s'ouvre sur ses options, toutes REPLIÉES**, et les présences annoncées pour CETTE séance viennent en premier (`presencesPour(occurrence.key)`, sous le nom de la fiche si le compte est relié, sinon sous le pseudo, avec « (sans fiche) »). C'est le plus souvent pour elles qu'on clique une séance. Une section ne s'ouvre d'elle-même que pour montrer un refus (`erreur=`, `photos=`). Le panneau porte une `key` sur la clé de l'occurrence. Avec le droit de les voir (module `absences`) :
  - « Aucune présence annoncée pour cette séance » s'affiche s'il n'y en a pas ;
  - une lecture qui échoue l'écrit (« n'ont pas pu être lues ») au lieu d'annoncer que personne ne vient.
  La grille porte « N présences » par séance, jamais sur une séance annulée.
- **Une accroche rend un événement « ouvrable »**, et la carte cesse alors de mener à sa page. C'est voulu — la modale est le contenu le plus proche, et le seul accès à ses photos — mais elle doit donc porter un lien « Voir l'événement », sinon l'image de couverture et le corps de l'article deviennent injoignables depuis l'emploi du temps.
- **Une Server Action ne refuse jamais en silence.** Un `return` muet laisse le bouton se réarmer sans rien changer à l'écran, ce qui se lit comme une panne — un titre fait d'espaces satisfait le `required` du navigateur et arrivait ici pour rien. Le refus repart dans l'URL (`&erreur=<motif>`), comme `&photos=<n>`, et le panneau l'affiche.
- **Le formulaire « modifier cette semaine » pré-remplit les valeurs courantes.** Un champ vide vaut « reprendre la valeur du créneau », et c'est le seul moyen d'y revenir champ par champ : il faut donc que vider soit un geste explicite. Ne pas déplacer cette règle dans `replaceOccurrence` en faisant retomber les champs vides sur l'exception précédente — cela supprimerait la capacité.
- **« Une semaine sur N » s'affiche via `intervalleEffectif()`, jamais via `intervalWeeks` brut.** Sans semaine de référence ni date de début, `slotOccursOn` fait revenir le créneau CHAQUE semaine : lire la colonne brute annonçait « une semaine sur 2 » au-dessus d'une grille qui le montrait tous les dimanches.
- **Le programme récurrent présenté au public (`programmeEnVigueur`) retient ce qui a une VRAIE séance à venir dans son cycle**, en interrogeant `slotOccursOn`, et non ce dont les bornes enferment la date du jour. Autour d'un déplacement fait selon la règle ci-dessus, la comparaison brute gardait l'activité terminée et annonçait « Repos » la veille de la première séance de la nouvelle. La page recrutement le lit en **strict** : le repli vide deviendrait « Repos » sept jours sur sept.
- La modale publique n'utilise **aucun JavaScript** : ancre + `:target`. Donc pas d'Échap ni de piège à focus, et surtout **pas d'`aria-modal`**, qui promettrait un confinement inexistant.
- **La fermeture de cette modale vise un fragment qui ne désigne aucun élément** (`#ferme`). Un fragment non résolu laisse le défilement intact ; `#` et `#top` remontent en haut, et toute ancre réelle amène sa cible à l’écran — la page sautait à chaque fermeture. Ne jamais donner cet identifiant à un élément.

## Espace membre (connexion Discord)
- **Ce que voit un membre, et rien d'autre** : ses présences (annoncer ou retirer, semaine par semaine), leurs graphiques, sa description publique (proposée, publiée après validation de l'admin) et ses infos privées. Ni photo, ni nom, ni grade : ceux-là restent à l'admin.
- **N'entre que le compte Discord relié à une fiche ACTIVE** (`staff.discord_user_id`) — chaque membre a la sienne dès son admission. Le droit d'entrer se **relit en base à chaque requête** (`etatMembre`, mis en cache par rendu) : délier le compte ou désactiver la fiche ferme l'espace aussitôt, contrairement aux permissions de l'admin, figées à la connexion.
- **Deux sessions qui ne se touchent pas, scellées par DEUX CLÉS** : `qp_admin_session` par `SESSION_SECRET`, `qp_membre` par une clé DÉRIVÉE (`cleDeSessionMembre`, HMAC, `lib/membre/cle.ts`). Avec la même clé, la connexion d'un membre relisait un cookie d'admin glissé sous `qp_membre` et le rescellait à neuf : une ex-admin pouvait prolonger sans fin son accès (constaté en revue, reproduit). Ne jamais revenir à un secret partagé. `ouvrirSessionMembre` vide aussi la session avant d'écrire, et la marque `genre: "membre"` reste en seconde ligne. `npm run test:espace` scelle de vrais cookies pour le prouver.
- **La durée se donne au SCEAU (`ttl`), pas au cookie.** iron-session scelle pour 14 jours par défaut : un `maxAge` de 30 jours seul laissait un cookie mort au 15e jour. Sans `maxAge`, il en déduit celui du cookie (ttl − 60 s).
- **`etatMembre` ne lève pas** : base injoignable = `indisponible` (la page de connexion le dit), cookie abîmé = ignoré comme s'il n'existait pas. Seuls ces deux cas sont rattrapés : une session d'une autre clé ou expirée est simplement vide.
- **`exigerMembre()` dans CHAQUE page et CHAQUE action de l'espace.** La mise en page `(membre)/layout.tsx` le fait aussi, mais ne suffit pas : elle ne se réexécute pas à chaque navigation, et une Server Action se joint par un POST direct. Une clé d'activité reçue (formulaire) se revérifie contre le programme de la semaine lu en STRICT (`basculePermise` → `verifierBascule`). L'écriture se fait avec le compte Discord de la SESSION, jamais celui du formulaire.
- **OAuth2** (`lib/membre/oauth.ts`, pur, réseau injecté, `npm run test:espace`) : `state` aléatoire dans un cookie httpOnly limité à `/api/membre`, 10 min, à **usage unique** (effacé au retour, quoi qu'il arrive) et comparé à durée constante ; le code s'échange côté serveur avec `DISCORD_CLIENT_SECRET` ; l'identité vient de `/users/@me`, jamais d'un paramètre. Le jeton n'est pas conservé. `sameSite: "lax"` et non `strict` pour ce cookie : le retour arrive de discord.com.
- L'adresse de retour (`/api/membre/discord/retour`) se déclare **à l'identique** dans le portail développeur (OAuth2 → Redirects). Elle se construit par `urlDuSiteOuDeLaRequete()` : un `Host` falsifié ne mènerait nulle part, Discord refusant toute adresse non déclarée.
- Les refus de connexion repartent en **code** (`?erreur=sans-fiche`) ; la page `/espace/connexion` rédige le message. Le détail technique d'un échec va dans le journal du serveur (`[espace] connexion Discord en echec`).
- **Un code d'URL se traduit par `messageDe()`** (`lib/messages.ts`), jamais par `TABLE[code]` : `?erreur=constructor` lisait une propriété HÉRITÉE (une fonction), et la page entière tombait sur l'écran d'erreur — à la portée de n'importe quel lien.
- **React 19 remet un formulaire à zéro après CHAQUE action, refus compris.** Les formulaires de l'espace (`components/espace/`) ont donc des champs NON contrôlés (`defaultValue`, que la remise à zéro respecte, menu compris), et l'action renvoie la saisie avec le refus (`EtatFormulaire.saisie`) : le formulaire se remonte dessus (`key={etat.essai}`). Un menu contrôlé revenait sur « Vacances » pendant que l'état gardait l'ancien motif, et l'envoi suivant enregistrait un motif que personne n'avait choisi (constaté en revue). Ne jamais repasser un `<select>` d'un tel formulaire en `value` contrôlée. La clé porte AUSSI les valeurs de la base : un champ non contrôlé ignore un nouveau `defaultValue`. Un texte changé ailleurs (autre onglet, administration) laissait le formulaire sur l'ancien, que l'envoi suivant réécrivait. La règle complète est écrite en tête de `FormulaireDescription.tsx`. Après un refus, le message prend le focus (`AlerteRefus`) : le champ qui l'avait a disparu avec le remontage.
- **Mes présences (`/espace`, `?semaine=<lundi>` lu par `semaineDemandee`)** : les mêmes règles, la même table et les mêmes requêtes que le bot et l'admin (`lib/presences/core.ts` et `queries.ts`). Le module `lib/membre/regles.ts` n'en tire que ce que l'écran doit dire (`etatCompteur`, `basculePermise`, `adressePresences`). Le rôle Discord « déclarer » n'est PAS exigé sur le site : avoir une fiche active, c'est être membre.
- **Un bouton par activité, qui envoie l'intention qu'il AFFICHE** (`intention=venir` / `retirer`, lue par `lireIntention`), jamais « l'inverse de l'état lu ». Annoncer deux fois ou retirer deux fois ne change rien, et le message le dit (« C'était déjà noté »).
- **Commencée = verrouillée** (« ✓ Tu étais là » / « — ») : sinon le compteur se rattraperait après coup. Une séance **annulée** s'affiche comme telle, sans bouton. Si la personne s'y était annoncée, on le lui dit : la présence ne compte plus, mais on ne l'efface pas, car elle recompterait si la séance était rétablie. Une présence sur une activité sortie du programme est signalée et comptée à part (« elle ne compte pas »).
- **Le programme se lit en STRICT, page comprise** (`getWeek(lundi, true)`). Le repli tolérant afficherait « 0 / 2, aucune activité », ou des boutons sur des séances annulées. Une lecture impossible se DIT dans la page (message, pas d'écran d'erreur), et l'action refuse avec `erreur=indisponible` sans rien écrire.
- **Un jour mixte du calendrier** (une activité faite, une autre à venir) se dit « ✓ 1 +1 » : case pleine pour ce qui est fait, le nombre à venir à part. Le graphique « Par semaine » écrit le repère d'une semaine non exigée à la verticale sur téléphone (une colonne fait ~19 px) et ne masque que la date, une colonne sur deux. Jamais de `sr-only` sur un `<table>` : `overflow: hidden` ne s'y applique pas et `nowrap` allongeait la page de plus de 300 px.
- **Le compteur dit son état en MOTS** (`etatCompteur`). Il ne promet jamais un choix impossible : « Encore N activités à choisir » seulement s'il en reste assez d'ouvertes. Sinon « Il en manque N, et il ne reste qu'une activité… », « … plus aucune activité n'est ouverte », ou « Semaine terminée : il en a manqué N ». C'est un compteur, pas une relance.
- **« Je viens » se change SUR PLACE** (`BoutonPresence`, `useActionState`, `changerPresence`) : l'action rend son message au bouton cliqué et `revalidatePath` redessine la page (compteur, boutons) dans la même réponse. Une redirection ramenait la page en haut à CHAQUE clic, alors qu'on coche au moins deux activités par semaine. Aucun texte ne passe par l'adresse ; le message s'annonce (`role="status"` / `"alert"`) sans voler le focus.
- **Description publique modérée** : table `staff_description_requests`, une proposition par fiche. En proposer une nouvelle la REMPLACE sous un **nouvel identifiant**, et l'admin accepte un identifiant (verrou `FOR UPDATE`, relue sous verrou : même id, toujours `pending`) : elle ne publie jamais un texte qu'elle n'a pas lu. Refusée, la proposition reste avec son motif, pour être retravaillée. Vide = demander le retrait de sa description.
- **Verrous : toujours par la FICHE d'abord** (index unique `staff_id`), puis la ligne. `proposerDescription` supprime par la fiche ; `accepterProposition` lit d'abord la fiche sans verrou, puis verrouille PAR elle. Verrouiller par l'identifiant prenait l'ordre inverse et s'interbloquait avec un membre qui proposait au même instant. Toute écriture de ces tables passe en plus par `avecReprise()` (`lib/membre/reprise.ts`, pur) : la victime d'un interblocage (1213) est annulée en entier par le serveur, donc rejouée, trois essais au plus — deux onglets qui enregistrent ensemble suffisent à en produire un.
- **Proposition et infos privées sont signées par le COMPTE qui les a écrites** (`discord_user_id`), et le membre ne relit que les siennes. Une fiche reliée par erreur au compte de quelqu'un d'autre ne lui livre donc pas ce que le vrai titulaire avait écrit. Vider un champ n'efface que l'info de CE compte (ce qu'on n'a pas vu ne s'efface pas) ; une valeur saisie remplace l'info et la signe.
- **Côté admin, un texte d'un ANCIEN compte est signalé, jamais attribué à la titulaire** (`auteurActuel`) : une proposition orpheline ne se publie pas — `accepterProposition` relit sous verrou le compte de la fiche et refuse (`erreur=auteur`) — elle ne peut que se supprimer ; des infos orphelines s'affichent sur une ligne à part, avec leur compte, et se suppriment d'un bouton. Ces suppressions REFUSENT ce qui appartient à la titulaire actuelle : elle seule l'efface, depuis son espace.
- **« Retirer ma proposition » ne retire que LA proposition affichée** (son `id` part avec le formulaire), si elle est EN ATTENTE, et le dit quand il n'y a plus rien à retirer (`erreur=deja-traitee`) : sans ces filtres, le geste annonçait un succès après une publication, effaçait un refus et son motif avant qu'ils soient lus, ou retirait depuis un vieil onglet une proposition plus récente, jamais vue.
- **Refuser obéit aux mêmes vérifications que publier** (`refuserProposition` : verrous dans le même ordre, en attente, auteur encore relié) : refuser le texte d'un ancien compte annonçait « le membre voit le motif » alors que personne ne le lirait. Les propositions orphelines déjà refusées restent listées, pour pouvoir être supprimées. Une fiche simplement DÉLIÉE n'est pas une erreur de liaison : l'écran le dit autrement, pour ne pas pousser à supprimer les textes de sa titulaire.
- **Les écritures du membre revérifient le lien fiche ↔ compte DANS la transaction** (`verifierLien`, `FOR UPDATE`) : `exigerMembre` le vérifie avant, mais une liaison corrigée entre-temps laissait l'ancien titulaire écraser la proposition ou les infos de la nouvelle. Ordre des verrous : proposition puis fiche (comme publier), fiche puis infos (comme supprimer des infos ou une fiche). La suppression d'une fiche (`deleteResource`) descend en cascade dans ces tables : elle passe aussi par `avecReprise`.
- **Infos privées** : `lib/membre/infos.ts` est la SEULE liste des champs (formulaire, admin, enregistrement). Une ligne par info dans `staff_private_infos` : ajouter un champ ne demande aucune migration ; **une clé ne se renomme pas** (les valeurs y sont attachées). Seules les clés de la liste sont lues du formulaire. Jamais affichées sur le site public.
- Les deux tables ont une **clé étrangère `ON DELETE CASCADE`** vers `staff` : supprimer une fiche emporte ses infos privées. C'est une question de vie privée, pas de ménage.
- **Dans l'admin, l'espace membre est un ONGLET de « Équipe & membres »** (`OngletsSororite`) : Fiches (`/admin/staff`, la liste du registre) · Descriptions à valider (`/admin/espace-membres`) · Infos privées (`?vue=infos`) · Comptes Discord (`/admin/espace-membres/comptes`) — demande du club, pas d'entrée de menu à part. Les quatre sont gardés par le module `staff`. Gardé par le module **`staff`** (pas de nouveau module, donc pas de `db:sync-permissions`). La pastille des propositions en attente est sur « Équipe & membres » (`badges.staff`), et l'entrée reste allumée sur `/admin/espace-membres`. Ses lectures LÈVENT : un repli vide afficherait « aucune proposition » pendant qu'une membre attend.
- **Côté membre, chaque onglet se découpe en SOUS-ONGLETS** (`PanneauOnglets`, `?vue=`) plutôt qu'en blocs empilés — demande du club, pour un écran compact. Des liens, pas un `tablist` : chaque vue a son adresse et marche sans JavaScript. Une action qui réussit ramène à la vue où l'on attend son effet : des infos enregistrées → `?vue=infos`. « Mes présences » n'a pas de sous-onglets : sa navigation est par semaine (`NavigationSemaine`, liens `scroll={false}`, `aria-current` sur « Cette semaine », voisins hors des bornes de `semaineDemandee` non proposés).
- **Graphiques** (`lib/membre/graphiques.ts`, pur) : deux sous-onglets, « Par semaine » (par défaut : 12 semaines, ligne du minimum) et « Calendrier » (`?vue=calendrier`, `?mois=`). Même règle que le compteur et l'admin (`bilanSemaine` : seules comptent les présences sur des activités encore au programme), donc programme lu en STRICT (`activitesDesSemaines`). Lecture impossible = message, jamais des barres à zéro. Minimum atteint ou non : couleur ET coche ✓. Passé ou à venir dans le calendrier : case pleine avec ✓ ou case en pointillé. Couleurs uniquement par jetons (`gold`, `mist`, `gold-light`). Un mois venu de l'URL passe par `moisDe()` (« 2026-13 » a la bonne forme et ne désigne rien), années bornées 2000–2100. Les graphiques gardent `?mois=` d'une vue à l'autre.
- Le lien « Espace membre » de la navigation est **fixe** : lire la session dans la mise en page du site rendrait chaque page dynamique. `/espace` renvoie à la connexion s'il le faut.
- **Pour l'essayer en local sans Discord** : une route temporaire `app/zz-*` qui appelle `ouvrirSessionMembre(<compte d'une fiche>)` en développement seulement, supprimée avant tout commit (puis `rm -rf .next/dev`). Le tunnel SSH 3307 pointe vers la base de PRODUCTION : n'y tester que des REFUS (activité commencée, clé inexistante, semaine hors bornes, description inchangée), qui n'écrivent rien. « Je viens » ÉCRIT en base.

## Présences (règles communes)
- **Le club annonce ses PRÉSENCES, pas ses absences.** Chaque membre doit suivre **au moins 2 activités par semaine** (lundi → dimanche). L'obligation est un COMPTEUR (le membre voit « 1 / 2 », l'admin voit qui est en dessous) : rien n'est bloqué, aucun message de relance (choix du club).
- **Une seule source de règles, PURE (`npm run test:presences`), lue par le site, le bot et l'admin.** Une règle recopiée de deux côtés finit par diverger.
  - `lib/presences/core.ts` : `activitesDeLaSemaine`, `estRepos`, `programmeDeLaSemaine`, `commencee`, `bilanSemaine`, `verifierBascule`, `changementsPresences`, `semaineDemandee`.
  - `lib/presences/suivi.ts` : `suiviDesSemaines`, le juge des semaines.
  - `lib/presences/compteur.ts` : `etatCompteur`, la phrase du compteur, la même sur le site et dans le bot.
- **UN SEUL JUGE DES SEMAINES : `suiviDesSemaines`**, pour le tableau de l'admin, le compteur et les graphiques du membre, et le bot.
  - Il reçoit l'arrivée et les semaines excusées de la fiche ACTIVE du compte (`contexteDuCompte`, `null` et vide pour un compte sans fiche active), le programme de chaque semaine (`programmesDesSemaines`, lu en STRICT) et les présences AVEC leur date.
  - Pourquoi : chaque écran jugeait à sa façon, et la même semaine se lisait « non exigée » chez l'admin, « en dessous du minimum » dans les graphiques du membre et « il en manquait 2 » dans le bot.
  - Une semaine non exigée (`estExigee` faux : avant l'arrivée, semaine d'arrivée, excusée, moins de 2 activités) ne s'affiche jamais comme un manque : ni ✗, ni rouge, ni « il en a manqué ». Elle porte son mot (`motDuStatut`), **même REMPLIE** : la recrue qui a fait 2 activités sa semaine d'arrivée lit « Semaine d'arrivée : pas exigée », comme dans le graphique et chez l'admin, jamais « Obligation remplie ».
  - **Un compte SANS fiche active n'est jamais jugé** (`contexteDuCompte(...).ficheActive` faux) : le bot lui montre « N/2 » et la liste, sans « il en a manqué » ni « Encore N à choisir ». Une fiche partie (« A quitté le club ») est dans ce cas.
- **Le passé est FIGÉ** (`PasseFige`, passé à `bilanSemaine` et `comptesParSemaine` ; `suiviDesSemaines` le fait seul).
  - Une présence d'un jour PASSÉ compte même si son activité a disparu depuis du programme recalculé. Elle ne cesse de compter que si l'activité a été ANNULÉE.
  - Pourquoi : l'emploi du temps n'a pas d'historique. Mettre un créneau au repos, le déplacer, le passer en « Repos » ou le supprimer le retire AUSSI des semaines passées. Les présences faites cessaient alors de compter, et une semaine jugée réussie basculait en échec, deuxièmes chances et essais compris (constaté en revue).
  - C'est sûr : une présence n'a pu être annoncée que sur une activité au programme et pas encore commencée.
  - Tout écran qui JUGE ou COMPTE une semaine passée doit passer `passe` et les DATES des présences.
  - **Le nombre d'activités d'une semaine passée suit la même règle** : `suiviDesSemaines` reçoit `presencesDeTous` (les présences de TOUT LE MONDE sur la période, `presencesEntre`) et compte aussi les activités qui ont eu lieu puis quitté le programme (`activitesRetireesDuPasse`). Sans cela, une semaine de 2 activités dont l'une est mise au repos après coup devenait « non exigée » et son ✓ comme son ✗ disparaissaient. Le verdict d'une semaine ne dépend pas de qui la regarde, d'où les présences de tous et non les siennes seules. **Tout appelant de `suiviDesSemaines` passe `presencesDeTous`.**
  - **Limite connue** : le passé se fige au JOUR (`date < aujourd'hui`), pas à l'heure, parce qu'une présence ne mémorise pas l'heure de l'activité. Une séance DU JOUR déjà faite, puis mise au repos, ne compte donc qu'à partir du lendemain.
- **Une présence désigne une OCCURRENCE par sa clé** (`slot-<id>-<date>`, `extra-<id>`, `event-<id>`) — table `presences`, UNIQUE (compte, activité) : s'annoncer deux fois ne crée rien de plus. La clé ne bouge ni à l'annulation, ni à la modification, ni au rétablissement.
- **Un Repos ne s'affiche pas à l'espace membre s'il n'a pas été annoncé** (pas de bouton, pas de carte), et sans annonce son annulation non plus. Annoncé avant de devenir Repos, il s'affiche en disant que la présence ne compte plus (jour à venir) ou compte encore (jour passé).
- **Comptent : les activités au programme, non annulées, hors « Repos »** (créneaux, activités ponctuelles, événements). « Venir » à un jour de repos aurait rempli l'obligation. **Le critère est `estRepos`, jamais `category !== "repos"` recopié** : le site proposait « Je viens » sur un Repos que l'action refusait ensuite, le bot le listait « à choisir », et le rappel de 18 h l'annonçait à @everyone avec ✅ ❌ ❓. Une présence sur une séance annulée ne compte plus mais n'est pas effacée : elle recompterait si la séance était rétablie.
- **Commencée = verrouillée** (heure de Paris, `maintenantIci`) : sinon le compteur se rattraperait après coup.
- **Une présence se range au jour de l'activité** (`presences.date`), et c'est ce jour qui permet de lire une semaine. Un ÉVÉNEMENT déplacé emporte ses présences (`recalerPresencesEvenement`, appelé par `saveResource`), et le jour d'un événement se calcule par `jourDeLEvenement` — la même règle que la grille. Un créneau ou une activité ponctuelle n'en a pas besoin (la clé porte la date, ou le jour ne change pas).
- **Le programme se lit en STRICT partout où l'on écrit ou juge** (`getWeek(lundi, true)`) : un repli vide passerait pour « aucune activité », ou accepterait une séance annulée.
- **Toute semaine venue d'une URL ou d'un composant passe par `semaineDemandee`** (`lundiDemande` + bornes de 26 semaines en arrière, 8 en avant).
- Le module de permissions garde sa CLÉ `absences` (libellé « Présences ») : clé héritée du projet d'origine, que l'on ne renomme pas (pas de migration de `role_permissions`). Il n'existe pas de table `absences` ici.

## Suivi des présences (admin)
- `/admin/presences` est gardé par `requirePermission("absences")`, avec trois vues choisies par l'URL :
  - **Tableau** (par défaut) : fiches actives × 8 semaines, navigation par blocs de 8 avec `?debut=` ; à côté, Membres en essai, Deuxièmes chances, Recalées, Ont quitté.
  - **Semaine** (`?vue=semaine&semaine=`) : résumé, liste « Sous le minimum », gestes de l'administration, puis grille membres × activités.
  - **Vue d'ensemble** (`?vue=ensemble`) : 12 semaines glissantes, comptes sans fiche compris.
- La logique d'écran vit dans `app/admin/(panel)/presences/calculs.ts` (PUR, testé par `npm run test:fiches`). Elle n'applique que les règles de `lib/presences/core.ts` et `suivi.ts`, sans en recopier aucune. Les lectures et écritures vivent dans `lib/presences/suivi-queries.ts`.
- **L'emploi du temps s'y lit en STRICT** (`getWeek(lundi, true)`, une lecture par semaine), et les lectures LÈVENT. L'écran JUGE qui est sous le minimum : un programme illisible rendu vide ferait passer chaque semaine pour « sans activité », ou compter une séance annulée.
- **Une semaine dont le programme compte moins de 2 activités n'est jugée pour personne** (statut `sans-activite`, « – »). Sans cela, une semaine de fermeture du club se lisait « 0 ✗ » pour toutes. C'est `suiviDesSemaines` qui le décide, pour l'admin comme pour le membre et le bot.
- **L'obligation est celle des FICHES ACTIVES.** Un compte sans fiche active apparaît (vue Semaine, vue d'ensemble) mais n'est jamais jugé : ni ✓ ni ✗, ni nom en évidence, ni place dans le résumé. Une fiche active sans compte garde sa ligne et porte « compte non relié — elle ne peut pas s'annoncer ». Le lien vers l'onglet n'est montré qu'avec le module `staff`.
- **La couleur ne porte jamais seule l'information.** Sous le minimum : teinte `danger` + « ✗ » + texte pour lecteur d'écran. Atteint : « ✓ ». Le nom est mis en évidence avec la mention « N semaine(s) sous le minimum ». « arrivée », « abs » (motif en infobulle), « en cours », et vide avant l'arrivée.
- **Une deuxième chance se juge sur les activités FAITES (commencées).** Une annonce pour samedi ne vaut pas réussite le mardi ; les annonces à venir s'affichent à part (« + 1 annoncée »).
  - Elle se donne pour une semaine non terminée ; sinon le refus `erreur=semaine-passee`.
  - Elle n'est proposée qu'à une fiche sous le minimum d'une semaine COMMENCÉE (jugée ou en cours). L'action ne revérifie pas ce point : c'est le choix de l'administration, et le geste se retire.
- **Quatre actions, jamais une bascule** : excuser / retirer l'excuse, donner / retirer une deuxième chance. Chacune envoie la valeur VOULUE.
  - Écriture : `INSERT IGNORE` ou `DELETE` sur fiche + lundi.
  - La fiche doit exister et être ACTIVE, vérifié DANS la transaction sous `FOR UPDATE`. `INSERT IGNORE` ravalerait sinon une violation de clé étrangère au rang de simple avertissement.
  - Une excuse déjà posée garde son motif ; pour le changer, on retire puis on excuse de nouveau.
  - Toute semaine reçue passe par `lundiDemande`, et l'action REFUSE (`erreur=semaine`) celle que `semaineDemandee` ramènerait à la semaine courante.
  - Refus en code d'URL, traduits par `messageDe`. Une base injoignable donne `erreur=base`, journalisé, rien d'écrit.
- `lignesDuTableau` et `bilansDeLaSemaine` (`calculs.ts`) passent `presencesDeTous` à `suiviDesSemaines` : leur argument doit contenir les présences de TOUT LE MONDE sur la période, pas seulement celles de la ligne jugée.
- `?debut=` passe par `debutDuTableau` : `lundiDemande`, puis bornes de 52 semaines en arrière et 8 en avant. Les liens « 8 semaines avant / après » disparaissent hors bornes.
- **Essai** : un essai terminé depuis plus de 52 semaines n'est pas compté (« non compté : essai terminé il y a plus d'un an »), jamais « 0 ».
- **Essai** : listé tant que « Période d'essai jusqu'au » est posée sur une fiche active. Une fois terminé, l'essai le dit (« à valider (videz la date) ou recaler »). Sans date d'arrivée, ses présences ne se comptent pas (« ? ») : on n'invente pas de début. Le chargement est borné aux semaines où l'on peut s'annoncer.
- **Fiche** (`appliquerSuiviDeLaFiche`, dans `lib/admin/suivi-fiche.ts`) :
  - à la création d'une fiche ACTIVE, ou quand une fiche inactive en base devient active, une arrivée vide vaut aujourd'hui (jour de Paris). **`setApplicationStatus` ne pose JAMAIS d'arrivée sur le brouillon d'une candidature acceptée** : la poser à l'acceptation la figeait avant l'activation, et la nouvelle membre s'affichait « ✗ N semaines sous le minimum » si on l'activait plus tard ;
  - **au même moment, une fin d'essai vide vaut l'arrivée + `DUREE_ESSAI_JOURS` − 1 jours** (`finDEssaiParDefaut`, dans `lib/presences/suivi.ts`) : sept jours, le jour d'arrivée compris, le dernier inclus comme `essaiJusquAu` — décision du club (décembre 2026), pour toute fiche qui entre, staff compris. Pour changer la durée, c'est cette constante, et le texte d'aide du champ la lit ;
    - elle part de l'arrivée EFFECTIVE (posée à aujourd'hui, ou saisie à la main), mais **n'est posée que si cet essai n'est pas déjà fini** : une arrivée saisie pour une membre de longue date ne lui colle pas un essai « terminé, à valider ou recaler » ;
    - une fin d'essai saisie, longue ou courte, est gardée ;
    - **elle ne se repose pas sur une fiche DÉJÀ ACTIVE** : vider la date est alors le geste de VALIDATION de l'essai, et c'est aussi comment on enregistre une fiche sans essai (la créer, puis vider la date). Aucun rattrapage des fiches actives déjà en base. Une fiche INACTIVE qui redevient active compte, elle, comme une entrée : réactivée avec une arrivée récente et un essai vide, elle en reçoit un (avec une arrivée ancienne, non) ;
    - jamais sur une fiche qui reste ou naît inactive, ni sur une fiche avec un départ ;
  - un départ (`estDepart`, sinon nul) force la fiche INACTIVE et prend la date du jour si rien n'est saisi ;
  - sans départ, pas de date de départ ;
  - une fin d'essai antérieure à l'arrivée est refusée.
- **Un champ `date` du registre est une CHAÎNE `YYYY-MM-DD`** : `coerceField` la valide par `estDateISO` et la REFUSE sinon. `ResourceForm` l'affiche telle quelle : relue en `Date` puis en heure locale, elle reculait d'un jour à l'ouest de Greenwich. Les dates des créneaux (`anchorDate`, `startsOn`, `endsOn`) passent elles aussi en chaînes, ce qu'attendent leurs colonnes `mode: "string"`.
- **Une fiche sans date d'arrivée voit toutes les semaines passées de la période jugées.** À la création, l'arrivée vaut aujourd'hui ; pour une fiche reprise d'avant, renseigner « Arrivée le » (la semaine d'arrivée n'est pas exigée), sinon elle s'affiche « N semaines sous le minimum ».

## Bot Discord des présences
- **Pas de processus permanent.** Discord appelle `/api/discord/interactions` à chaque commande, clic ou choix dans un menu. Une interaction est une requête HTTP. Ne pas réintroduire de passerelle sans besoin réel (réagir à un message écrit, à une réaction emoji, à une arrivée de membre).
- **La signature Ed25519 est la seule défense de cette route** : `proxy.ts` ne filtre que `/admin/:path*`, donc l'URL est publique et écrit en base. Elle se vérifie sur le corps **brut** (`await request.text()`), avant tout parsing : un aller-retour par JSON réordonne les clés et invalide la signature.
- Discord **sonde régulièrement l'URL** et la **retire** de l'application si elle ne répond pas. Un déploiement pendant lequel le site est coupé peut décrocher le bot : il faut alors recoller l'URL dans le portail.
- `lib/discord/bot-presences.ts` reçoit ses dépendances par injection (`Depot` : la semaine lue en STRICT, les présences d'un compte, l'application des changements, les présences d'une activité, les noms des fiches ; plus `cfg.maintenant`, jamais l'horloge). C'est ce qui rend testables les parcours complets **et les refus de permission** : `npm run test:discord`, sans Discord ni MySQL. Le câblage sur la base vit dans `lib/discord/depot-presences.ts`, parce qu'une route Next n'exporte rien d'autre que ses méthodes HTTP.
- **Commandes** :
  - `/presences` : un membre, sa semaine ;
  - `/presents [jour]` : rôles `DISCORD_ROLES_LISTER`, qui vient à chaque activité du jour ;
  - `/panneau-presences` : rôles `DISCORD_ROLES_PANNEAU`, à défaut `LISTER` ; le panneau public n'a qu'un bouton, « Mes présences ».
  - Après tout changement de nom, d'option ou de description : `npm run discord:commands`. L'appel **remplace** l'ensemble des commandes du serveur.
- **Le menu de la semaine est à choix MULTIPLES** : Discord renvoie la liste COMPLÈTE de ce qui est coché, jamais une bascule. Pour savoir ce qui a été DÉCOCHÉ, il faut savoir ce qui était PROPOSÉ. On le relit dans le message d'origine (`optionsDuMenu`), et à défaut on prend les 25 premières activités. Sans cela, une présence absente du menu (la 26e activité de la semaine) passait pour décochée et était retirée.
- Ne bougent que les activités proposées ET encore modifiables (`changementsPresences`). Si une activité a commencé ou a été annulée entre l'affichage et le choix, le message le dit (« n'a pas pu changer »), jamais en silence.
- **Le rôle `DISCORD_ROLES_DECLARER` sert à s'ANNONCER.** Sans lui, on relit et on RETIRE ses propres présences : le menu ne propose alors que celles-ci. Un choix qui ajoute sans le rôle est refusé EN ENTIER : un retrait appliqué seul ferait croire le reste enregistré.
- **Un bouton du panneau PUBLIC répond par un message NEUF** (`message`), jamais par `remplacer` : une mise à jour modifierait le panneau pour tout le salon. Les composants `abs:*` (ceux d'un panneau des absences que ce serveur Discord n'a jamais eu : le gestionnaire vient du projet d'origine et reste, inoffensif), les anciens formulaires et les commandes `/absences` et `/panneau-absences` répondent en éphémère : « Le club annonce maintenant ses présences : utilise le bouton « Mes présences » du nouveau panneau. »
- **Les identifiants des composants d'un même message doivent être UNIQUES.** Les boutons de semaine portent un suffixe (`pres:sem:<lundi>:p|c|s`). Sans lui, sur la semaine suivante, « Semaine précédente » et « Cette semaine » visent le même lundi, et Discord refuse le message entier.
- Toute semaine venue d'un composant passe par `semaineDemandee`. Hors bornes, la semaine en cours s'affiche AVEC une alerte. Une validation du menu sur une semaine hors bornes n'écrit rien et le dit.
- `/presents` :
  - le jour se lit par `lireJour` : formes françaises, « aujourd'hui », « demain », « hier » ; sans année, l'année la plus PROCHE, car on consulte la séance d'hier comme celle de demain ;
  - le jour passe ensuite par `lundiDemande` : « 0000-01-01 » est valide, mais sa semaine sort du calendrier ;
  - noms : celui de la fiche si le compte est relié, le pseudo sinon, triés PUIS échappés (`echapperMarkdown`) ;
  - les 2000 caractères sont PARTAGÉS entre les activités, pour qu'une longue liste ne fasse pas disparaître les suivantes.
- **Le bot juge comme l'admin** (`suiviDesSemaines`, `etatCompteur`) : le `Depot` fournit le contexte du compte (`ficheActive`, arrivée, excuses) et les présences de TOUT LE MONDE (`presencesDeTous`, lues AVANT d'écrire, et qui LÈVENT en cas d'échec : pas de repli sur les seules présences de la personne). Un compte SANS fiche active n'est jamais jugé : « N/2 » et la liste, avec « Pas de fiche de membre active : semaine non jugée ». La coche n'est posée que sur une semaine EXIGÉE et remplie.
- **Un menu resté ouvert n'annule pas ce qui a changé ailleurs** : on compare le choix à l'état AFFICHÉ (`options[].default` du message d'origine), pas à la base. Une option que la personne n'a pas touchée garde l'état de la base.
- Un « Repos » n'est jamais proposé ni listé (`estRepos`), et `rappelsDus` et `prochaineApres` l'écartent : il déclenchait un rappel @everyone invitant à s'annoncer à une activité impossible à choisir.
- `echapperMarkdown` neutralise aussi `[ ] ( ) < >` et les préfixes de ligne (`#`, `>`, `-`) : un pseudo `[Lyra](https://…)` devenait un lien cliquable dans le rappel public.
- Toutes les réponses du bot portent `allowed_mentions: { parse: [] }` : un pseudo ou un titre « @everyone » s'affiche sans réveiller personne.
- **Une base injoignable fait LEVER, jamais « aucune activité ».** La route répond par une panne lisible, et cette panne ne promet pas que rien n'a été écrit : l'erreur peut survenir en relisant, après un enregistrement réussi.
- Les droits viennent de listes d'identifiants de rôles dans l'environnement, jamais du code. Les identifiants Discord se stockent en **chaîne** (`estIdDiscord`, `lib/discord/ids.ts`).
- `DISCORD_SALON_ABSENCES` garde le nom du projet d'origine mais désigne le salon du panneau des PRÉSENCES : c'est là que les commandes sont acceptées, et c'est vers lui que renvoie le rappel. **Il n'y a pas de journal des absences** : `DISCORD_SALON_LOG_ABSENCES` n'est pas lue.

## Fiches et comptes Discord
- **Une présence se rattache à une fiche par `staff.discord_user_id`, jamais par le nom.** Les pseudos de ce serveur mentent : « Nom Star Stable | surnom » ou « Nom/surnom », changés d'une déclaration à l'autre, orthographiés autrement que la fiche (« Macclaw » / « Mcclaw »), parfois en lettres décoratives Unicode (« ℳ𝒾𝓈𝓀𝒾𝓃 𝒢𝓇𝒶𝓎𝓌𝑒𝑒𝓀 »). Index unique : un compte ne désigne qu'une fiche.
- **Le rapprochement par nom ne fait que PROPOSER** (`lib/membre/rapprochement.ts`, pur, `npm run test:fiches`). Deux comptes aussi ressemblants pour une fiche, ou deux fiches aussi proches d'un compte : aucune suggestion plutôt qu'un tirage. Le prénom seul ne suffit pas, même long — il vient d'une liste fermée de Star Stable : c'est le nom de famille qui distingue.
- **La liaison est l'onglet « Comptes Discord » de « Équipe & membres »** (`/admin/espace-membres/comptes`), gardé par le SEUL module `staff`, comme les autres onglets. Il exigeait aussi `absences` quand il vivait sous l'écran des présences ; or un onglet visible qui éjecte vers /admin est pire que pas d'onglet. Les comptes proposés sont les membres du serveur et les comptes vus dans les présences (`comptesDesPresences`, dans `lib/membre/fiches.ts`).
- Le compte se choisit aussi **depuis la fiche elle-même** (champ « Compte Discord », `dynamicOptions: "comptes-discord"`). Trois garde-fous : la liste **exclut les comptes qu'une autre fiche porte déjà** (les proposer menait droit à un refus, après la saisie) ; `resolveDynamicFields` reçoit la ligne éditée pour **toujours proposer la valeur déjà enregistrée** — sans elle, une liste incomplète (Discord muet, compte parti du serveur) aurait fait afficher la première option au navigateur, et enregistrer sans toucher au champ aurait délié la fiche en silence ; et `saveResource` dit QUELLE fiche porte déjà le compte au lieu de laisser échouer l'index unique.
- **Limite connue** : ce champ n'a pas l'équivalent du jeton `avant-<id>` de l'écran de liaison. Deux personnes qui modifient la MÊME fiche en même temps : la dernière gagne. L'écran de liaison, lui, écrit onze fiches d'un coup, d'où sa protection.
- **Une suggestion n'est JAMAIS présélectionnée dans la liste** : la liste montre la base, et accepter une suggestion est une case à cocher (« Cocher les N suggestions » pour aller vite). Présélectionnée, une suggestion refusée revenait choisie à chaque affichage — rien ne mémorise un refus — et se réécrivait au premier « Enregistrer » donné pour une autre ligne.
- **Le formulaire renvoie l'état qu'il a affiché** (`avant-<id>`) : si un lien a changé depuis — autre onglet, autre administratrice — tout est refusé (`erreur=perime`). Sans cela la valeur envoyée gagnait toujours et écrasait en silence un lien corrigé entre-temps.
- Les noms se comparent après **NFKC** (qui ramène les lettres décoratives aux lettres ordinaires), sans accents ni casse, sur la partie qui précède `|` ou `/`.
- **L'écriture délie d'abord, puis relie**, dans une transaction : échanger deux comptes entre deux fiches dans l'autre ordre heurte l'index unique (vérifié : `ER_DUP_ENTRY`). `liensAEcrire` refuse aussi un doublon contre les fiches absentes du formulaire.
- **Les lectures de cet écran LÈVENT.** Il écrit à partir de ce qu'il lit : un repli vide présenterait onze fiches « sans compte », et « Enregistrer » les délierait toutes.
- La liste des membres (`lib/discord/membres.ts`) exige le **Server Members Intent** (portail développeur, onglet Bot). Sans lui Discord répond 403 : l'écran le dit et ne propose que les comptes vus dans les présences. `membresDuServeur` ne lève jamais.
- Une erreur de liaison repart dans l'URL en **code + numéros de fiche** (`?erreur=doublon&fiches=1,3`), et la page rédige le message : un texte libre dans l'URL laisserait fabriquer un lien qui affiche n'importe quoi dans l'admin.

## Rappel des cours dans Discord

- **Pas de processus permanent**, comme pour le bot : une tâche planifiée appelle `/api/cron/rappels`, la route décide, poste et s'arrête. Un `setInterval` ne survit pas à un redéploiement et se dédouble si le serveur lance plusieurs instances.
- **Le cron lit en STRICT, la vitrine en tolérant.** `getWeek(monday, true)` fait remonter une base injoignable ; sans cela le repli de `safe()` — écrit pour que la page publique reste affichable — devient « aucune séance », donc « rien de prévu aujourd'hui », posté dans le salon ET enregistré comme envoyé. Un mensonge que plus aucun passage ne dément. Pire si seules les exceptions manquent : une séance annulée est annoncée comme normale. La route sort en 503 sans rien poster ni réserver — se taire ne coûte rien, la fenêtre dure des heures et le passage suivant arrive plus tard (dix minutes avec `*/10`, une heure avec `0 16,17`). Même principe pour les présences de la séance (voir ci-dessous).
- **Un repli n'est pas une donnée.** Toute lecture tolérante consommée par quelque chose qui DÉCIDE — et non qui affiche — doit être stricte. Se poser la question à chaque nouvel appelant de `getWeek`, `getSlots` ou `fichesDe`.
- **Le rappel est un ENCADRÉ, et la mention reste AU-DESSUS, dans `content`.** Une mention placée dans un encadré s'affiche mais ne notifie personne : la déplacer dans l'encadré ferait taire le rappel sans aucune erreur. Un test vérifie qu'aucune mention n'apparaît dans l'encadré.
- **Par défaut, le rappel notifie `@everyone`** — demande du club : il y avait trop de rôles à citer. Réglage du SITE `DISCORD_MENTION_RAPPEL` (`lireDestinataires`, dans `lib/schedule/mentions.ts`, pur) : vide ou `everyone` = tout le serveur, `aucune` = personne, un ou plusieurs identifiants séparés par des virgules = ces rôles. **Une valeur illisible ne notifie personne** — une faute de frappe, ou « aucune » mêlé à autre chose : réveiller tout le serveur serait pire que se taire un soir. L'ancienne variable `DISCORD_ROLE_RAPPEL` n'est plus lue.
- **Chaque cours peut choisir QUI prévenir** (`mentions`, colonne de `schedule_slots` ET de `schedule_overrides`) : « tout le monde » ou un ou plusieurs rôles, cochés dans l'admin. Même précédence que les autres champs : l'exception datée l'emporte sur le créneau, qui l'emporte sur le réglage du site, et **rien de coché ne veut pas dire « personne » mais « ne rien dire »** (le niveau du dessus s'applique). Les cases se trouvent dans le panneau d'une séance (modifier cette semaine, ajouter, modifier une activité ponctuelle) et dans le formulaire du créneau récurrent (champ `mentions` du registre, `dynamicOptions: "roles-mentionnables"`). Le panneau annonce « Rappel : … » dans son en-tête, par le MÊME calcul que la route — seulement pour une séance qui peut encore être rappelée (ni annulée, ni « Repos », ni déjà commencée, heure de Paris), un événement du site compris : son rappel suit le réglage du site.
  - **Les rôles proposés viennent de `DISCORD_ROLES_MENTIONNABLES`** (« Nom=identifiant », séparés par des virgules ; un nom sans virgule ni point-virgule). Aucun identifiant de rôle dans le code. **La porte, c'est l'ENVOI** : `destinatairesDuCours` ne laisse passer que les rôles de cette liste, donc un identifiant glissé dans une requête fabriquée n'ouvre aucune mention, et un rôle retiré de la liste cesse d'être notifié partout, cours déjà réglés compris. Le réglage du SITE (`DISCORD_MENTION_RAPPEL`), lui, n'est pas filtré : il vient de la même main que la liste.
  - **Un choix dont plus aucun rôle n'est dans la liste notifie PERSONNE, jamais le réglage du site** (qui réveillerait tout le serveur). Se taire ne coûte rien. Le rapport de la route dit qui est mentionné (`mention`, en clair) pour que ce silence se voie : `?blanc=oui` le montre avant d'envoyer.
  - **L'enregistrement GARDE les identifiants bien formés même hors liste, et le formulaire les montre cochés** (« Rôle retiré de la liste (…1234) : ne prévient plus personne »). Les effacer était le piège (constaté en revue) : un rôle retiré de la liste disparaissait du formulaire, un enregistrement sans rapport — changer un titre — écrivait « rien de coché », donc « ne rien dire », donc le réglage du site : un cours silencieux se mettait à réveiller `@everyone`. Décocher la case le retire pour de bon. Même raison pour `enregistrerMentions` quand la liste est momentanément vide.
  - **« Modifier cette semaine » n'enregistre pas une COPIE du choix du créneau** : le formulaire montre le choix courant, qui est celui du créneau, et le renvoyer tel quel figeait la séance hors du créneau. Un choix identique à celui du créneau (`memesMentions`) s'enregistre `null`.
  - « Tout le monde » est seul quand il est coché : il contient les rôles. Un **événement du site** n'a pas ce choix (il vient d'une autre table) : son rappel suit le réglage du site.
  - **Installer la colonne AVANT de déployer le code qui la lit** : `npm run db:setup-schedule` (additif, rejouable). `getSlots` sélectionne toutes les colonnes du schéma, donc une colonne absente fait échouer la lecture du programme, que `safe()` dégrade en emploi du temps VIDE sur le site public. Dans ce sens-là l'ancien code ne voit rien (il ignore une colonne qu'il ne connaît pas) ; l'ordre inverse coupe le site.
- **C'est la DESCRIPTION qu'on borne, pas le message.** Limites d'un encadré : titre 256, description 4096, 25 champs, valeur de champ 1024, total 6000. La description reçoit ce qui reste une fois le reste posé ; la liste des présences se coupe à la frontière d'un nom (« … et 12 autres »). Couper à l'aveugle avait emporté le pied et tranché le renvoi `<#…>` en plein milieu.
- **Le lien d'un salon s'écrit dans la VALEUR d'un champ**, pas dans le titre : `<#id>` ne s'affiche en lien que dans la description et les valeurs de champ.
- **`url` est omise, jamais vide** : Discord refuse le message entier devant une adresse invalide. Elle vient de `urlDuSite()`.
- **La question de présence ne figure que sous un rappel de séance.** Un soir sans cours ne demande la présence de personne.
- **Le rappel d'une séance liste les présences annoncées** (`presencesPour(occurrence.key)`). On les lit par la CLÉ de la séance, pas par sa date : c'est elle que les présences désignent. Le nom est celui de la fiche si le compte est relié, le pseudo sinon. S'il n'y a personne, le rappel dit « Personne pour l'instant. » : un champ absent ne se distinguerait pas d'un oubli. Ces présences se lisent en STRICT et AVANT toute réservation, sinon la route sort en 503 sans rien poster. Un repli vide posterait « Personne » au-dessus d'une séance où des membres se sont annoncées, et le rappel, réservé, ne repartirait jamais corrigé. Le champ « Pas encore annoncée ? » renvoie au panneau, `<#DISCORD_SALON_ABSENCES>` (valeur validée par `estIdDiscord`).
- **Couleurs des encadrés** : `COULEUR_ACCENT` (`lib/discord/protocole.ts`, `0xe8b4bc`, le rose perle `--qp-rose-pearl`) est la seule source de l'accent côté Discord. `COULEURS.rien` est le gris perle (`--qp-grey`), `COULEURS.annulee` un ambre distinct de l'accent, pour qu'une annulation ne ressemble pas à une séance.
- Les réactions ✅ ❌ ❓ sous le rappel restent pour l'instant, en attendant la décision du club : elles font doublon avec les présences annoncées et ne sont enregistrées nulle part.
- **Sans la permission « Intégrer des liens », Discord retire l'encadré EN SILENCE** et répond 2xx : il ne reste que la mention, une notification vide. `poster()` lit donc le message créé dans la réponse et compare les encadrés envoyés et reçus. Détecté, le rappel reste réservé (reposter ajouterait une seconde notification vide) et le rapport dit `envoye-sans-encadre` — c'est une permission à accorder, pas un bug.
- **Le bot pose ✅ ❌ ❓ sous chaque rappel de séance**, via `lib/discord/reactions.ts`, qui **NE LÈVE JAMAIS**. C'est la propriété qui compte : l'appel se fait APRÈS l'envoi et HORS de son `try`, parce que le `catch` de l'envoi rend la réservation — une erreur de réaction qui l'atteindrait ferait reposter le message entier, et une permission manquante produirait des doublons. Les échecs vont au rapport et au journal.
- **La phrase de présence est FABRIQUÉE depuis `PRESENCE`**, la même liste que les réactions posées : deux listes tenues à part finiraient par annoncer un ❓ que le bot n'a pas posé.
- Les réactions partent **une par une**, jamais en parallèle : c'est la meilleure chance qu'elles s'affichent dans l'ordre ✅ ❌ ❓ — la documentation de Discord ne garantit pas cet ordre, mais des requêtes parallèles le rendraient aléatoire à coup sûr. Un 429 est attendu une fois s'il demande moins de 3 s ; au-delà on renonce en rapportant le délai demandé. Chaque requête a un délai maximal de 5 s : sans lui, un Discord muet ferait attendre les rappels suivants derrière un détail visuel.
- **Tout appel du bot porte un `User-Agent` `DiscordBot (url, version)`** : la documentation l'exige, faute de quoi une requête « peut être bloquée ».
- **Borner chaque champ ne borne pas l'encadré.** Le total de 6000 porte sur la somme : vingt annulations un même jour le dépassaient. Les champs variables se posent dans la place qui reste, et ceux qui ne tiennent pas sont comptés (« et 3 autres séances annulées »), jamais tus.
- **Limite connue, non corrigée** : si l'administratrice annule une séance après l'envoi du rappel, le message « séance annulée » part ; si elle la rétablit ensuite, rien ne repart, et ce message reste le dernier mot du salon. Corriger demanderait un troisième `kind` (« reprise ») pour que l'unicité continue de garantir l'absence de doublon.
- **`CRON_SECRET` est la seule défense de cette route** : `proxy.ts` ne filtre que `/admin/:path*`. Sans le secret configuré, la route refuse tout — jamais l'inverse. Comparaison à durée constante.
- **On RÉSERVE avant d'envoyer, et on rend la réservation si l'envoi échoue.** L'ordre inverse posterait deux fois quand l'enregistrement échoue, et deux passages simultanés posteraient deux fois tout court. Un rappel manqué se rattrape au passage suivant ; un doublon dans le salon ne se rattrape pas. La garantie réelle est l'UNIQUE sur `(occurrence_key, kind)`, pas la mémoire du processus.
- **Distinguer la collision d'unicité des autres échecs d'insertion.** Un `catch` nu affichait « déjà réservé » devant une table vide, ce qui envoie chercher un doublon qui n'existe pas — alors que la vraie cause était une colonne absente.
- **`allowed_mentions` n'est pas optionnel, et n'autorise QUE la mention choisie** (`mentionsAutorisees`) : `parse: ["everyone"]` pour @everyone, la liste exacte des rôles choisis pour des rôles, `parse: []` sinon. Ouvrir `everyone` est sans danger ici parce que `content` ne porte QUE notre mention : la description d'une séance — où quelqu'un pourrait écrire « @everyone » — vit dans l'encadré, où aucune mention ne notifie. Ne jamais mettre de texte saisi dans `content`.
- **Sans la permission « Mentionner @everyone, @here et tous les rôles », Discord poste quand même et ne prévient personne**, en silence (la mention s'affiche en clair). Le message créé le dit (`mention_everyone`, `mention_roles`) : `mentionRetenue` le lit — avec plusieurs rôles, il suffit qu'UN manque dans la réponse (rôle non mentionnable) pour le signaler — et le rapport dit `envoye-sans-mention`, réservation gardée — même logique que l'encadré supprimé. La permission « Mentionner @everyone, @here et tous les rôles » a été accordée au bot à son invitation sur le serveur Discord actuel : à revérifier dans le salon des rappels si un rappel arrive sans notification. Aucun identifiant de rôle ou de salon ne s'écrit dans ce fichier ni dans le code : ils vivent dans l'environnement du serveur.
- Le moment se compare en heure de **Paris**, jour et heure au mur (`maintenantIci`). « 18 h » veut dire 18 h ici, et l'écart avec UTC change deux fois par an : comparer des instants absolus ferait partir le rappel à 19 h la moitié de l'année.
- **Les journées vides sont annoncées**, avec une clé `jour-<date>` fabriquée pour que l'unicité en base joue son rôle sans changer la table — les préfixes existants étant `slot-`, `extra-` et `event-`, aucune collision n'est possible. Ce message ne mentionne aucun rôle : notifier chaque soir pour annoncer qu'il ne se passe rien apprendrait à couper les notifications du salon, ce qui ferait taire les rappels qui comptent. Sa fenêtre se ferme à minuit, et non au début d'une séance qui n'existe pas.
- **Un titre se met en gras après `trim()`.** Discord n'ouvre le gras que si le `**` fermant colle au texte : un titre saisi avec une espace finale — il en existe en base — affichait `**Dressage **`, astérisques comprises.
- **Le rappel porte sur le JOUR MÊME, à 18 h.** La règle exacte est « le 18 h qui précède le plus près la séance » : le jour même pour un cours après 18 h, la veille sinon. Formulée ainsi la fenêtre n'est jamais vide — la variante « ouvrir à minuit quand la séance est avant 18 h » l'était pour une séance à 0 h 00 pile, qui n'aurait alors jamais été annoncée, en silence.
- **La fenêtre est courte (trois heures pour un cours de 21 h)**, donc un seul passage quotidien de la tâche planifiée ne laisse aucun rattrapage : un passage manqué fait disparaître la séance.
- **Le fuseau d'une tâche planifiée se RELÈVE, il ne se suppose pas.** Un planificateur compte en heure du SERVEUR ou dans un fuseau réglé sur la tâche elle-même ; un serveur est souvent en UTC. « 18:00 » sans fuseau de tâche vaut alors 20 h à Paris l'été et 19 h l'hiver. Pour 18 h à Paris toute l'année en UTC : **`0 16,17 * * *`** — l'été le passage de 16 h poste, l'hiver c'est celui de 17 h, et l'unicité en base rend l'autre inoffensif. Serveur ou tâche en heure de Paris : `0 18 * * *`. Indépendant du fuseau : `*/10 * * * *`, inoffensif pour la même raison (UNIQUE sur `(occurrence_key, kind)`). Relever avant de choisir : `date` sur le serveur, ou `SELECT @@system_time_zone`. **Ne jamais recommander `16:00` seul** : c'est le correctif évident, il marche l'été et cesse sans erreur visible au passage à l'heure d'hiver. Toute recommandation d'horaire doit être convertie en UTC et vérifiée sur les deux saisons.
- **La tâche lance `npm run rappels:appeler`** (`scripts/appeler-rappels.ts`), pas un `curl` : le planificateur du panneau n'accepte que npm, node, npx ou php, et le script traduit le rapport en code de sortie — c'est le **verdict** de `lib/schedule/passage.ts` (pur, testé par `test:rappels`) qui décide ce qui rend un passage rouge. Il ne suit pas les redirections, lit le secret dans l'environnement (jamais dans un argument) et ne l'écrit nulle part. Toute nouvelle issue de la route (un `etat` de plus dans le rapport) doit entrer dans ce verdict, sinon elle restera verte.
- **La route répond 200 même quand rien ne part** : `dus: 0` (fuseau faux, fenêtre pas ouverte), `echec` d'un envoi Discord (jeton absent, salon faux). Un horaire faux ne se voit donc ni dans le planificateur ni par `curl -f` : tester à blanc (`?blanc=oui`), appeler l'adresse finale en https sans redirection, et lire le message dans le salon.
- La décision vit dans `lib/schedule/rappels.ts`, **module pur** : l'instant courant est une donnée, pas une lecture de l'horloge, et c'est ce qui rend le moment testable. `npm run test:rappels` après toute modification.
- Le helper `createdAt()` de `schema.ts` **fixe le nom de colonne à `created_at`** : le nom du champ TypeScript ne le renomme pas. Une colonne qui doit s'appeler autrement se déclare à la main.

## Permissions admin
- La liste des modules vit dans `lib/auth/modules.ts` (seule source, sans `server-only` pour que les scripts la lisent). Un module n'existe pas tant que `role_permissions` ne le mentionne pas : après tout ajout, `npm run db:sync-permissions`, sinon `requirePermission()` le refuse même au Superadmin.
- Les permissions sont figées dans le cookie de session à la connexion : une permission accordée ne prend effet qu'à la connexion suivante.
- `saveResource` et `deleteResource` vérifient `requirePermission(<ressource>)` : une Server Action se joint par un POST direct.
- Le module `absences` garde sa CLÉ (inscrite dans `role_permissions`) mais suit les PRÉSENCES : libellé « Présences », écran `/admin/presences`.
- Le COMPTE admin se revérifie en base à chaque rendu (`sessionAdmin`) : un compte supprimé ou désactivé perd l'accès aussitôt.

## Ordre d'affichage (glisser-déposer)
- **Aujourd'hui, seule la liste « Équipe & membres » (`staff`) se réordonne.** L'ordre ne s'y saisit pas, il se glisse. Une ressource se déclare réordonnable par `ordre` dans `lib/admin/registry.ts` ; sa liste admin passe alors par `ListeOrdonnable`. **Ne jamais mettre `sortOrder` dans ses `fields`** : le formulaire d'une fiche réécrirait son rang à chaque enregistrement, par-dessus l'ordre glissé. Les autres ressources (partenaires, FAQ, tenues…) gardent leur champ « Ordre » saisi à la main : pour les passer au glisser-déposer, ajouter `ordre`, retirer le champ, et vérifier que chaque lecture publique passe par `triOrdonne()`.
- **Un seul ordre pour tout le monde.** La page « Équipe » sépare le staff (grandes cartes) des membres, chaque groupe gardant l'ordre relatif de la liste admin : glisser une fiche n'importe où dans la liste suffit.
- **L'admin et le site trient par la MÊME fonction, `triOrdonne()`**, départage compris (`ancien` : à rang égal, la plus ancienne d'abord). Tant que personne n'a rien glissé, tous les rangs valent 0 : sans départage commun, la liste qu'on réordonne n'était pas l'ordre du site. Toute nouvelle lecture publique de `staff` passe par elle (`lib/data.ts`, `lib/admin/queries.ts`). Aucune migration : le premier glisser écrit les rangs 1, 2, 3…
- **Toute création donne `prochainRang()`** — `saveResource`, mais aussi l'insertion directe de l'acceptation d'une candidature (`app/admin/(panel)/recrutement/actions.ts`). Au rang 0 par défaut, la fiche passerait devant toutes celles qu'on vient d'ordonner. Toute nouvelle insertion dans `staff` doit faire pareil.
- **`reordonner()` (Server Action) revérifie la session ET la permission du module** : elle se joint par un POST direct. Elle rend un résultat (`ResultatOrdre`) au lieu de rediriger : le composant a déjà affiché le nouvel ordre et doit pouvoir le reprendre en disant pourquoi.
- **L'enregistrement refuse une liste qui ne désigne pas exactement les lignes en base** (`memesIdentifiants`) : la page a pu être chargée avant un ajout ou une suppression, et un ordre partiel laisserait des rangs se percuter. L'écriture est UNE instruction (`UPDATE … CASE`, `lib/admin/ordre-sql.ts`, sans `server-only` pour pouvoir la générer dans un script) : tout ou rien.
- **On saisit la ligne n'importe où**, sauf sur ses liens, boutons et champs, qui gardent leur clic. À la souris (et par la poignée ⠿), elle part après 5 px de mouvement : un simple clic ne déplace rien. **Au doigt, hors poignée, il faut un appui long** (250 ms) : sinon aucune liste de l'admin ne pourrait plus défiler au doigt. Au clavier : flèches ↑ ↓ sur la poignée (envoyées une demi-seconde après la dernière touche), Échap pendant un glisser.
- **Pendant le glisser, l'ordre du DOM ne change PAS** : la ligne suit le pointeur par une translation, les autres s'écartent pour montrer où elle tombera (`calculerGlisser`, `lib/admin/ordre-core.ts`, module PUR), et l'ordre n'est posé qu'au lâcher. La place visée se calcule avec le **haut** de la ligne tirée et non son centre : une ligne lâchée sans bouger reste en place quelles que soient les hauteurs. `npm run test:ordre` le vérifie — **le relancer après toute modification de `ordre-core.ts`**.
- Le glisser écoute le pointeur sur la **fenêtre**, pas sur la ligne, et s'annule sur Échap, perte de la fenêtre, mouvement sans bouton et `pointercancel`. Pendant un glisser, `<html>` porte `qp-glisser-en-cours` (`globals.css`) : pas de sélection de texte, curseur de prise partout. Un refus de l'enregistrement remet l'ordre de la base et le dit : une liste qui aurait l'air enregistrée sans l'être se découvrirait sur le site.

## Sécurité (non négociable)
- Tout endpoint sous `/admin` ou `/api/admin` doit vérifier la session via `requireAdmin()`.
- Validation `zod` systématique sur les entrées (formulaire, upload, query params).
- Bcrypt cost 12 minimum pour les mots de passe.
- Cookie session : `httpOnly`, `sameSite=lax`, `secure` en prod, `maxAge` raisonnable (ex. 7j).
- Jamais committer `.env.local` ni de secret. Toujours mettre à jour `.env.example` quand on ajoute une variable.
- Ne **jamais** exposer le port 3307 du tunnel SSH publiquement.

## Conventions de code
- **TypeScript strict**, pas de `any` implicite.
- Pages : `kebab-case` (dossier route Next), composants partagés : `PascalCase.tsx` dans `components/`.
- Pas de commentaires inutiles ; commenter seulement ce qui ne se devine pas.
- Préférer la composition de petits composants à une grosse page monolithique.
- Pas d'inline styles sauf cas exceptionnel — Tailwind ou variables CSS dans `globals.css`.
- Toute nouvelle dépendance doit être justifiée (taille, maintenance, valeur).

## Do / Don't
| ✅ Do                                                       | ❌ Don't                                                  |
|------------------------------------------------------------|-----------------------------------------------------------|
| Server Components + Server Actions par défaut              | Fetch direct BDD depuis un Client Component               |
| `await params` / `await cookies()` / `await headers()`     | Traiter `params` comme synchrone (Next 16 = async)        |
| Lire `node_modules/next/dist/docs/` en cas de doute        | Supposer que l'API Next 13/14 est encore valable          |
| `npm run lint` + `npm run build` avant de livrer           | Pousser sans vérifier que le build passe                  |
| Mettre à jour `.env.example` si on ajoute une var          | Commiter `.env.local`                                     |
| Petits composants ciblés, design respirant                 | Pages denses, blocs d'infos sans souffle visuel           |

## Quand on doute
1. Lire `context.md` (intentions, design, schéma).
2. Lire la doc Next locale (`node_modules/next/dist/docs/`).
3. Si vraiment ambigu : demander avant de coder.
