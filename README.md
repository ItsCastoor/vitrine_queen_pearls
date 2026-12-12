# 🌸 Vitrine Queen Pearls

Site vitrine officiel du club **Queen Pearls** — esprit *luxury fashion house*, palette nacrée / rose poudré / dorée.
Construit avec **Next.js 16** (App Router), **Tailwind 4**, **Drizzle ORM** + **MySQL** (accédé via tunnel SSH), et un **espace admin** intégré pour gérer le contenu sans toucher au code.

> 📖 **Pour comprendre le projet** (intentions, design, modèle de données) : lire [`context.md`](./context.md).
> 🤖 **Pour contribuer au code** (règles, conventions) : lire [`AGENTS.md`](./AGENTS.md).

---

## ✨ Vue d'ensemble

- **Vitrine publique** : Accueil, Le Club, Équipe, Recrutement, Galerie, Événements, Tenues, Lore, Journal, Partenaires, FAQ, Livre d'Or, Hall of Fame.
- **Espace admin** (`/admin`) : compte unique en BDD (bcrypt), CRUD complet sur tout le contenu, upload d'images.
- **Pas d'utilisateurs publics** : aucun signup, aucun profil.

---

## 🧰 Pré-requis

| Outil           | Version       | Vérifier                   |
|-----------------|---------------|----------------------------|
| Node.js         | **≥ 20.x**    | `node --version`           |
| npm             | ≥ 10.x        | `npm --version`            |
| MySQL/MariaDB   | distant       | accès SSH au serveur       |
| Client SSH      | OpenSSH       | `ssh -V`                   |
| Git             | récent        | `git --version`            |

---

## 🚀 Procédure de démarrage

### 1. Cloner et installer

```bash
git clone <repo-url> vitrine_queens_pearl
cd vitrine_queens_pearl
npm install
```

### 2. Configurer les variables d'environnement

```bash
cp .env.example .env.local
```

Puis ouvrir `.env.local` et renseigner :

- `DB_USER`, `DB_PASSWORD`, `DB_NAME` (côté MySQL distant)
- `SESSION_SECRET` — chaîne aléatoire de 32+ caractères. Générer :
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
- `ADMIN_BOOTSTRAP_USERNAME` et `ADMIN_BOOTSTRAP_PASSWORD` — identifiants du premier compte admin (modifiables ensuite depuis `/admin/parametres`).

> ⚠️ `DB_HOST=127.0.0.1` et `DB_PORT=3307` sont fixés par défaut : c'est l'extrémité **locale** du tunnel SSH (voir étape suivante).

### 3. Ouvrir le tunnel SSH vers la BDD

La base MySQL n'est **pas exposée publiquement**. On y accède via un tunnel SSH qui relie le port `3307` de votre machine au port `3306` de la BDD sur le serveur distant.

Dans un terminal **dédié** (à laisser ouvert pendant tout le développement) :

```bash
ssh -N -L 3307:127.0.0.1:3306 <user>@<host-distant>
```

| Option                   | Rôle                                                                   |
|--------------------------|------------------------------------------------------------------------|
| `-N`                     | N'exécute aucune commande distante, sert juste à porter le tunnel      |
| `-L 3307:127.0.0.1:3306` | Mappe `localhost:3307` (local) → `127.0.0.1:3306` (sur le serveur SSH) |

Si vous utilisez une clé SSH spécifique :
```bash
ssh -N -L 3307:127.0.0.1:3306 -i ~/.ssh/queen_pearls user@host
```

Sur Windows (PowerShell), même commande (OpenSSH fourni par défaut sur Windows 10+).

**Vérifier que le tunnel fonctionne** :
```bash
# depuis un AUTRE terminal
mysql -h 127.0.0.1 -P 3307 -u <DB_USER> -p
```

### 4. Initialiser la base de données

```bash
# Crée / met à jour les tables à partir de lib/db/schema.ts
npm run db:push

# Crée le compte admin initial (depuis ADMIN_BOOTSTRAP_*)
npm run db:seed
```

> En production, préférer `npm run db:generate` (génère les migrations SQL) puis `npm run db:migrate` (les applique).
>
> **Note sur `db:push`** — Si les tables existent déjà, `drizzle-kit push` peut échouer avec
> `Error: Multiple primary key defined` (`ER_MULTIPLE_PRI_KEY`). C'est une limite connue de
> l'introspection MySQL de drizzle-kit avec les clés primaires `bigint unsigned auto_increment` :
> il ne détecte pas la PK existante et tente de la recréer. **Cela signifie que le schéma est
> déjà en place** — l'erreur est sans danger. Pour les évolutions de schéma ultérieures, utilisez
> le workflow de migrations (`db:generate` puis `db:migrate`) plutôt que `db:push`.

### 5. Créer la table des formulaires dynamiques

```bash
# Idempotent : crée la table form_definitions si elle n'existe pas (aucune donnée écrite)
npm run db:setup-forms
```

Tant que cette commande n'a pas été lancée, le site fonctionne avec les formulaires d'origine ;
seul l'enregistrement depuis `/admin/formulaires` est impossible. Voir
[Formulaires dynamiques](#-formulaires-dynamiques).

### 6. Installer l'emploi du temps, les présences et l'espace membre

```bash
# Additif et rejouable : colonnes de `staff`, tables du planning, des présences,
# des rappels et de l'espace membre, puis permissions du Superadmin
npm run db:setup-planning
```

Ne **jamais** passer par `db:push` pour cela sur une base déjà installée. Le script
n'amorce aucun programme : l'emploi du temps se saisit dans `/admin/emploi-du-temps`.

> **Ordre en production.** Le code lit de nouvelles colonnes de `staff` : sans elles, la page
> « Équipe » retombe sur une liste vide. Lancer `db:setup-planning` **avant** de déployer
> le code, ou **immédiatement après** si la base n'est joignable qu'après déploiement.
> Les permissions étant figées dans le cookie de session à la connexion, **se reconnecter
> à l'admin** pour voir « Emploi du temps » et « Présences » (et « Dictionnaire »).
>
> **Niveaux et Dictionnaire.** `staff.niveau` est lue par l'espace membre à chaque requête : la
> colonne doit exister **avant** le déploiement, sinon la connexion des membres échoue. Pour que
> le bot ajuste aussi les rôles Discord : `DISCORD_ROLES_NIVEAUX` (voir `.env.example`), la
> permission « Gérer les rôles », et le rôle du bot au-dessus des trois rôles de niveau.
>
> **Examens.** `npm run db:setup-examens` (inclus dans `db:setup-planning`) crée `exams` et `exam_items`
> **avant** de déployer le code qui les lit, puis `db:sync-permissions` (module « examens »), puis
> `DISCORD_SALON_DIPLOMES` (voir `.env.example`) et un redémarrage. Se reconnecter à l'admin.

Les fiches existantes sont classées `staff` ou `membre` d'après leur grade (tout ce qui
n'est pas « Membre » est du staff) ; ce classement se corrige ensuite fiche par fiche, avec
la case « Fait partie du staff » de l'admin. La page « Équipe » affiche alors **Le Staff** (grandes cartes)
puis **Nos membres**. Brancher ensuite Discord : voir [Bot Discord](#-bot-discord).

### 7. Lancer le serveur de développement

```bash
npm run dev
```

### 8. Déploiement Plesk / Node.js

Après le build, Plesk doit lancer l'application Node, pas servir `.next/` comme un site statique.

```bash
npm run build
node server.js
```

Dans Plesk :

- **Application root** : dossier du projet
- **Startup file** : `server.js`
- **Startup command** : `node server.js`
- **Build command** : `npm run build`

Le fichier `server.js` écoute sur `PORT` (fourni par Plesk) et `0.0.0.0`.

Ouvrir [http://localhost:3000](http://localhost:3000) pour la vitrine, [http://localhost:3000/admin/login](http://localhost:3000/admin/login) pour l'admin.

---

## 📜 Scripts npm

| Commande                | Description                                          |
|-------------------------|------------------------------------------------------|
| `npm run dev`           | Serveur de dev (Turbopack)                           |
| `npm run build`         | Build de production                                  |
| `npm run start`         | Démarre le build de production                       |
| `npm run lint`          | Lint ESLint                                          |
| `npm run db:generate`   | Génère une migration SQL depuis le schéma Drizzle    |
| `npm run db:push`       | Synchronise la BDD avec le schéma (dev rapide)       |
| `npm run db:migrate`    | Applique les migrations SQL (prod)                   |
| `npm run db:seed`       | Crée le compte admin initial                         |
| `npm run db:setup-forms`| Crée la table des formulaires dynamiques             |
| `npm run db:setup-planning` | Installe planning, présences, rappels, espace membre, niveaux, Dictionnaire et examens (additif, rejouable) |
| `npm run db:setup-niveaux` | Seulement la colonne `staff.niveau` et la table `figures` (`-- --verifier` : contrôle seul) |
| `npm run db:setup-examens` | Seulement les tables `exams` et `exam_items` (`-- --verifier` : contrôle seul) |
| `npm run diplomes:preparer -- <dossier>` | Régénère `assets/diplomes/*.png` (pointillés effacés) depuis les images du club — à ne relancer que si le club change ses images |
| `npm run db:sync-permissions` | Accorde les nouveaux modules au Superadmin (inclus dans `db:setup-planning`) |
| `npm run db:clean-reports` | Supprime les fiches de séance sans photo (`-- --verifier` : contrôle seul) |
| `npm run discord:commands` | Déclare les commandes du bot (remplace celles du serveur) |
| `npm run rappels:appeler` | Un passage de la tâche des rappels (`-- --blanc` : à blanc) — sort en erreur si un rappel n'est pas vraiment parti |
| `npm run test:schedule` · `test:presences` · `test:discord` · `test:rappels` · `test:espace` · `test:fiches` · `test:niveaux` · `test:examens` · `test:ordre` | Tests purs, sans base ni Discord |

---

## 🧩 Formulaires dynamiques

Les cinq formulaires du site se construisent depuis **`/admin/formulaires`** (aussi accessible
par les liens « Modifier le formulaire » des pages Candidatures et Partenariats) :

| Clé              | Formulaire                  | Public            | Droit requis   |
|------------------|-----------------------------|-------------------|----------------|
| `member`         | Candidature membre          | `/recrutement`    | `recrutement`  |
| `staff_dressage` | Candidature instructrice    | `/equipe`         | `recrutement`  |
| `staff_saut`     | Candidature instructrice    | `/equipe`         | `recrutement`  |
| `staff_western`  | Candidature instructrice    | `/equipe`         | `recrutement`  |
| `partnership`    | Demande de partenariat      | `/partenaires`    | `partenaires`  |

**Principe.** Un formulaire est un document JSON (`lib/forms/types.ts`) : un titre, une
introduction, un message de confirmation et des **sections** de **questions** (réponse courte,
paragraphe, choix unique, liste déroulante, cases à cocher, date, nombre, image), chacune avec
son aide, son caractère obligatoire, sa condition « obligatoire seulement si… » et, pour les
cases à cocher, « toutes doivent être cochées ».

- **Version d'origine** : les formulaires historiques restent dans le code
  (`lib/recruitment/member-form.ts`, `staff-forms.ts`, `lib/partnership/partnership-form.ts`,
  rassemblés dans `lib/forms/registry.ts`). C'est ce qui s'affiche tant qu'on n'a rien modifié.
- **Personnalisation** : « Enregistrer » écrit le document dans la table `form_definitions`
  (une ligne par formulaire) et le met en ligne immédiatement. « Revenir à la version d'origine »
  supprime la ligne.
- **Candidatures déjà reçues** : jamais modifiées. À la relecture (admin), les réponses
  s'affichent selon le formulaire actuel ; une réponse à une question renommée ou retirée
  depuis garde son libellé d'origine (`lib/forms/view.ts`).
- **Champs reliés** (🔒) : certaines questions alimentent la fiche de candidature (pseudo,
  Discord, âge, logo du partenaire…). Leur texte se modifie, elles ne se suppriment pas et ne
  changent pas de type. La liste est dans `lockedQuestionIds` de `lib/forms/registry.ts` ;
  si une nouvelle donnée doit alimenter une colonne, ajoutez son identifiant ici **et** lisez-la
  dans l'action correspondante de `app/actions/public.ts`.
- **Import Google Forms** : depuis l'éditeur, un lien de formulaire Google *public* est converti
  et **ajouté à la suite** du formulaire (rien n'est remplacé). Seules les adresses
  `docs.google.com/forms` et `forms.gle` sont appelées (`lib/forms/google-import.ts`).
- **Sécurité** : le serveur ne fait pas confiance au navigateur. Chaque envoi est revalidé
  contre le formulaire du moment (`lib/forms/answers.ts`) : options inconnues, questions
  inventées et textes démesurés sont refusés ou écartés.

Ajouter une discipline d'instructrice : l'ajouter dans `STAFF_FORMS` **et** dans `FORM_KEYS`
(`lib/forms/registry.ts` ; une garde échoue au démarrage si les deux divergent).

---

## 🗓️ Emploi du temps

Le calendrier de `/emploi-du-temps` repose sur **deux niveaux**, et c'est ce qui permet
de changer une semaine sans refaire tout le programme :

| | Où | Effet |
|---|---|---|
| **Créneaux récurrents** | `/admin/emploi-du-temps` | « Tous les lundis 21 h, Dressage ». Vaut pour toutes les semaines. |
| **Exceptions** | `/admin/emploi-du-temps` | Annule, modifie ou ajoute une séance **pour une date précise uniquement**. |

Règle d'or : pour corriger une seule semaine, **ne pas toucher au créneau récurrent** —
poser une exception. Modifier le créneau change toutes les semaines, passées comme à venir.

Un créneau peut se répéter toutes les semaines, ou une semaine sur deux, sur trois… Dans
ce cas, renseigner la **semaine de référence** : sans elle, l'intervalle n'a aucun point
de départ et le créneau revient chaque semaine.

Les événements saisis dans `/admin/evenements` apparaissent dans le calendrier à leur
date, mêlés au programme. Une séance annulée **reste affichée, barrée**, avec son motif :
un visiteur qui attendait le Dressage du lundi doit voir qu'il est annulé, pas le voir
disparaître.

Un clic sur une séance ouvre sa fiche (description et photos), sans JavaScript.

```bash
npm run db:setup-schedule   # les deux tables (déjà inclus dans db:setup-planning)
npm run test:schedule       # récurrence, intervalles, exceptions, changements d'heure
```

`db:setup-schedule` **n'amorce aucun programme** : sur une base neuve la semaine est vide,
et c'est le club qui saisit le sien dans l'admin. La logique vit dans `lib/schedule/core.ts`,
module pur sans base ni Next — **à tester après toute modification** : une erreur de
récurrence ne plante pas, elle affiche un créneau la mauvaise semaine, en silence.

---

## ✅ Présences

Chaque membre annonce les **activités de l'emploi du temps où elle vient**, semaine par
semaine (lundi → dimanche), avec **au moins 2 activités par semaine**. C'est un
**compteur**, sans blocage ni relance : la membre voit « 1 / 2 », l'administration voit qui
est en dessous. Le minimum est la constante `PRESENCES_REQUISES` de `lib/presences/core.ts`.

- **Sur le site** : « Espace membre » → « Mes présences » (bouton « Je viens » par activité)
  et « Mes graphiques ».
- **Sur Discord** : le panneau « Mes présences », `/presences`, `/presents [jour]` pour
  l'encadrement, et le rappel du soir qui liste les présences annoncées.
- **Dans l'admin** (`/admin/presences`) : le tableau de suivi sur 8 semaines, les membres
  en essai, les deuxièmes chances, celles qui ont quitté ; la vue « Semaine » pour excuser
  une semaine ou donner une deuxième chance ; la vue d'ensemble sur 12 semaines. Quand une
  fiche entre dans le club (création avec « Actif » coché, ou activation d'un brouillon de
  candidature), « Arrivée le » prend le jour même et « Période d'essai jusqu'au » une semaine
  plus tard (sept jours, le jour d'arrivée compris) ; les deux restent modifiables, et vider
  l'essai d'une fiche déjà active le valide.

Le site, le bot et l'admin lisent **les mêmes règles** (`lib/presences/`, modules purs).

Une présence se rattache à une fiche par son **compte Discord** (`staff.discord_user_id`),
jamais par le nom : les pseudos changent. La liaison se fait dans « Équipe & membres » →
« Comptes Discord », ou depuis la fiche elle-même.

```bash
npm run test:presences   # règles des présences et du tableau de suivi
npm run test:fiches      # rapprochement fiches ↔ comptes, suivi de fiche
```

---

## 🤖 Bot Discord

Le bot n'a **aucun processus permanent** : Discord appelle
`https://<domaine>/api/discord/interactions` à chaque commande, clic ou choix de menu.
Cette route est publique ; sa seule défense est la **signature Ed25519** de Discord,
vérifiée sur le corps brut avant tout traitement.

Commandes : `/presences` (la semaine d'un membre), `/presents [jour]` (qui vient à
chaque activité du jour), `/panneau-presences` (publie le panneau dans un salon). Les
droits viennent de **listes d'identifiants de rôles** dans l'environnement, jamais du code.

### Brancher le bot (une fois)

1. Portail développeur (<https://discord.com/developers/applications>) → créer une
   application, puis un bot. **Bot** → *Reset Token* (affiché une seule fois) et cocher
   **Server Members Intent**.
2. Inviter le bot sur le serveur du club (portée `bot` + `applications.commands`).
3. Renseigner dans l'environnement du serveur : `DISCORD_BOT_TOKEN`,
   `DISCORD_APPLICATION_ID`, `DISCORD_PUBLIC_KEY`, `DISCORD_GUILD_ID`,
   `DISCORD_ROLES_DECLARER`, `DISCORD_ROLES_LISTER`, `DISCORD_ROLES_PANNEAU`,
   `DISCORD_SALON_ABSENCES` (le salon du panneau). Le détail de chaque variable est dans
   [`.env.example`](./.env.example).
4. **Redémarrer** le site, *puis* coller `https://<domaine>/api/discord/interactions` dans
   *General Information → Interactions Endpoint URL* : Discord envoie un PING signé
   à l'enregistrement, et refuse l'adresse si la clé publique n'est pas déjà en place.
5. Déclarer les commandes, puis publier le panneau avec `/panneau-presences` :

```bash
npm run discord:commands   # REMPLACE l'ensemble des commandes du serveur
```

L'URL d'interactions est **unique par application**. Discord la **sonde régulièrement** et la
retire si le site ne répond pas : après une panne ou un déploiement qui a coupé le site, la
recoller dans le portail. Si elle manque, les commandes répondent « L'application n'a pas
répondu », sans aucune trace côté site.

`DISCORD_PUBLIC_KEY` se colle **sans guillemet, sans espace, sans retour à la ligne** (64
caractères hexadécimaux) : mal collée, toutes les interactions reçoivent un 401.

```bash
npm run test:discord   # parcours complets et refus de permission, sans Discord ni base
```

---

## 🔔 Rappel des cours dans Discord

À 18 h, un message rappelle les séances **du jour** dans un salon : un **encadré** avec
la description de la séance, les présences déjà annoncées, la question de présence
(✅ je viens · ❌ je ne viens pas · ❓ je ne sais pas encore) et un lien vers le panneau.
La mention est posée **au-dessus** de l'encadré : une mention dans un encadré s'affiche mais
ne notifie personne. Les journées sans séance sont annoncées aussi, sans mention.

**Qui est prévenu se choisit cours par cours**, dans l'admin (« Qui prévenir à 18 h » :
tout le monde, ou un ou plusieurs rôles). Rien de coché : le niveau du dessus — le créneau
récurrent pour une modification d'une semaine, puis le réglage du site `DISCORD_MENTION_RAPPEL`
(`@everyone` s'il est vide). Les rôles proposés sont ceux de `DISCORD_ROLES_MENTIONNABLES`, au
format `Nom=identifiant` séparés par des virgules ; un rôle retiré de cette liste n'est plus
notifié, et le cours qui ne portait que lui reste silencieux. Le rapport de la route
(`?blanc=oui` pour l'essai à blanc) dit, pour chaque rappel posté ou simulé, qui est mentionné.

Trois réglages Discord conditionnent le rappel. Aucun ne fait échouer la route : l'absence
se lit dans le rapport (corps de la réponse, toujours HTTP 200).

| Réglage (permission du bot dans le salon) | S'il manque |
|---|---|
| **Intégrer des liens** | Discord retire l'encadré : seule la mention reste. Signalé `envoye-sans-encadre`. |
| **Mentionner @everyone, @here et tous les rôles** | Le message s'affiche, personne n'est notifié. Signalé `envoye-sans-mention`. |
| **Ajouter des réactions** + **Voir les anciens messages** | Le rappel part sans ✅ ❌ ❓. Signalé dans le rapport. |

Le bot doit avoir dans ce salon : « Voir le salon », « Envoyer des messages » et les trois
permissions du tableau. Variables : `CRON_SECRET` (**obligatoire** : sans lui la route refuse tout), `DISCORD_SALON_RAPPELS`
(le salon), `DISCORD_MENTION_RAPPEL`, `DISCORD_ROLES_MENTIONNABLES`, `DISCORD_BOT_TOKEN`. Générer un secret neuf :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### La tâche planifiée

> **À créer APRÈS la saisie du programme.** Sur un planning vide, la route annonce chaque
> soir « une journée sans séance ». À blanc (`?blanc=oui`) elle ne poste rien.

> **Le fuseau d'une tâche planifiée se relève, il ne se suppose pas.** Un planificateur
> compte en heure du SERVEUR (souvent UTC) ou dans un fuseau réglé sur la tâche. Relever
> avec `date` sur le serveur ou `SELECT @@system_time_zone`.

Pour un rappel à **18 h heure de Paris toute l'année** :

| Le planificateur compte en… | Expression |
|---|---|
| **UTC** | `0 16,17 * * *` (l'été le passage de 16 h poste, l'hiver c'est celui de 17 h) |
| **Europe/Paris** (serveur ou tâche) | `0 18 * * *` |
| Indifférent au fuseau | `*/10 * * * *` — sans danger : l'unicité en base empêche tout doublon |

**Ne jamais mettre `16:00` seul** : il marche l'été et cesse sans erreur au passage à
l'heure d'hiver. Et `0 16,17 * * *` dans une tâche déjà réglée sur Paris ne posterait
**jamais**.

```bash
curl -fsS -X POST -H "x-cron-secret: LE_SECRET" https://<domaine>/api/cron/rappels
```

**Quand le planificateur ne lance que `npm`, `node`, `npx` ou `php`** (le panneau d'hébergement),
la commande de la tâche est `npm run rappels:appeler` : elle lit `CRON_SECRET` et l'adresse du site
(`SITE_URL`, à défaut `NEXT_PUBLIC_SITE_URL`) dans l'environnement du site, appelle la route en
POST sans suivre de redirection, et **sort en erreur** quand le rapport dit qu'un rappel n'est pas
vraiment parti (`echec`, `echec-reservation`, `envoye-sans-encadre`, `envoye-sans-mention`,
réactions non posées), ou sur un 401, un 503 ou une réponse qui n'est pas celle de la route.
C'est ce qui rend l'échec visible dans le planificateur, alors que la route, elle, répond 200.
Rien à faire sortir en erreur : « aucun rappel dû » (le cas normal presque tout le temps) et
« déjà réservé » (un autre passage a posté). `npm run rappels:appeler -- --blanc` fait l'essai à
blanc et imprime le message exact.

Appeler l'adresse **finale** en HTTPS : `curl` sans `-L` ne suit pas une redirection et la
tâche « réussit » sans avoir appelé la route. Si l'hébergeur ne sait faire que « récupérer
une URL », la route accepte aussi `?secret=…` (moins propre : le secret finit dans les
journaux).

> **Un échec d'envoi répond quand même 200.** `curl -f` voit le 401 (secret), les 503
> (salon absent, emploi du temps illisible) et le 500 (table des rappels absente).
> Un `DISCORD_BOT_TOKEN` absent ou expiré, ou un refus de Discord, restent à HTTP 200 avec
> un rapport `echec`. Tâche au vert ne veut donc pas dire rappel posté : tester à blanc,
> attendre un vrai passage, lire le salon.

```bash
curl -H "x-cron-secret: LE_SECRET" "https://<domaine>/api/cron/rappels?blanc=oui"
```

`blanc=oui` calcule tout et renvoie le message exact qui serait posté, sans l'envoyer ni
rien écrire en base : on attend un JSON avec `essai: true`.

Garanties : jamais deux fois le même rappel (réservation en base avant envoi, unicité sur
`(occurrence_key, kind)`), une séance annulée n'est jamais annoncée, le rappel lit
l'emploi du temps réel exceptions comprises. La fenêtre est courte (trois heures pour un
cours de 21 h) : un passage manqué fait disparaître la séance de ce soir-là.

```bash
npm run test:rappels   # le moment, la fenêtre, les mentions, les limites d'un encadré
```

---

## 🚪 Espace membre

Les membres se connectent avec **leur compte Discord** (`/espace`, OAuth2, portée
`identify`). N'entre que le compte **relié à une fiche active** : délier le compte ou
désactiver la fiche ferme l'espace aussitôt. Une membre y voit ses présences, ses
graphiques, sa description publique (proposée, publiée après validation de l'admin) et ses
infos privées — ni photo, ni nom, ni grade.

Dans l'admin, tout cela se gère dans **« Équipe & membres »** : Fiches · Descriptions à
valider · Infos privées · Comptes Discord (module de permission `staff`).

Configuration, dans le portail développeur → l'application → **OAuth2** :

- **Redirects** : ajouter **exactement** `https://<domaine>/api/membre/discord/retour`
  (et `http://localhost:3000/api/membre/discord/retour` pour le développement) ;
  Discord refuse toute adresse non déclarée à l'identique.
- **Client Secret** : *Reset Secret*, puis le poser dans `DISCORD_CLIENT_SECRET`.

Sans `DISCORD_CLIENT_SECRET`, le bouton répond « pas encore activée » et rien d'autre ne
change. L'identifiant client est `DISCORD_APPLICATION_ID`. La membre doit arriver par le
même domaine que celui déclaré (pas l'apex *et* `www`) : sinon le retour de connexion
échoue en `?erreur=etat`.

**Personne n'entre tant qu'aucune fiche active n'est reliée à un compte Discord** : créer
les fiches dans l'admin, puis les relier dans l'onglet « Comptes Discord ».

```bash
npm run test:espace   # OAuth, sessions scellées, règles du compteur et des graphiques
```

---

## 🗂️ Arborescence (résumé)

```
app/                    # Pages (publiques + /admin)
  api/admin/            # Route handlers admin (login, upload, …)
lib/
  db/                   # Drizzle (client, schema, migrations)
  auth/                 # Sessions, bcrypt
  forms/                # Formulaires dynamiques (types, réponses, registre, stockage, import Google)
  schedule/             # Emploi du temps : récurrence (core.ts, pur), requêtes, rappels
  presences/            # Règles des présences (core, suivi, compteur : purs) et requêtes
  discord/              # Bot : signature, protocole, panneau, dépôt, rappels, réactions
  membre/               # Espace membre : OAuth, sessions scellées, graphiques, fiches
  uploads.ts            # Helper d'upload
public/uploads/         # Images uploadées par l'admin (non versionnées)
scripts/seed-admin.ts   # Bootstrap du compte admin
proxy.ts                # Protège /admin/** (convention Next.js 16)
context.md              # Contexte projet (référence)
AGENTS.md               # Règles de contribution
```

Arborescence complète des pages : voir [`context.md`](./context.md) §3.

---

## 🔐 Espace admin

- URL de connexion : `/admin/login`
- Compte unique, créé par `npm run db:seed`
- Mot de passe modifiable depuis `/admin/parametres`
- Toutes les routes `/admin/**` sont protégées par le proxy (`proxy.ts`)
- Sessions stockées dans un cookie `httpOnly` signé (`SESSION_SECRET`)

Depuis l'espace admin, on peut gérer :
- Posts du journal, événements, galerie (avec upload d'images)
- Équipe & membres (fiches, descriptions à valider, infos privées, comptes Discord) — **l'ordre d'affichage se règle en glissant les lignes** (souris, doigt ou flèches du clavier) —, tenues, partenaires, FAQ, Hall of Fame
- Emploi du temps (créneaux récurrents et exceptions) et suivi des présences
- Modération du Livre d'Or et des candidatures de recrutement
- Textes éditables des pages Accueil / Club / Lore

---

## 🩺 Dépannage

| Problème                                                         | Piste                                                                                                                                                    |
|------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------|
| `ECONNREFUSED 127.0.0.1:3307`                                    | Le tunnel SSH n'est pas ouvert — relancer la commande `ssh -N -L …`                                                                                      |
| `ER_ACCESS_DENIED_ERROR`                                         | Vérifier `DB_USER` / `DB_PASSWORD` dans `.env.local`                                                                                                     |
| Port 3307 déjà utilisé                                           | Vérifier qu'aucun autre tunnel/MySQL local ne l'occupe, ou changer le port (mettre à jour `.env.local` ET la commande SSH)                               |
| Le tunnel se ferme tout seul                                     | Ajouter `-o ServerAliveInterval=60` à la commande SSH                                                                                                    |
| Build qui échoue avec `params` synchrones                        | Next.js 16 → `params` est async : `const { slug } = await params`                                                                                        |
| Images cassées en prod : `isn't a valid image ... received null` | L'optimiseur `next/image` ne peut pas se requêter derrière le proxy Plesk. Résolu via `images.unoptimized: true` dans `next.config.ts` (déjà configuré). |
| Images uploadées invisibles après déploiement                    | Vérifier que `public/uploads/` est **inscriptible** par l'utilisateur Node sur Plesk, et qu'il n'est pas écrasé à chaque déploiement                     |

---

## 📚 Pour aller plus loin

- [`context.md`](./context.md) — identité, charte graphique, modèle de données
- [`AGENTS.md`](./AGENTS.md) — conventions de code, règles Next.js 16
- Doc Next.js locale : `node_modules/next/dist/docs/`
