/**
 * Ce que l'écran des examens dit d'un geste (`?ok=<code>` / `?erreur=<code>` dans l'adresse : le code
 * voyage, la phrase est rédigée ICI — jamais l'inverse, sinon un lien fabriqué afficherait n'importe
 * quoi dans l'admin). Se traduit par `messageDe`, jamais par `TABLE[code]`.
 *
 * Module PUR, couvert par `npm run test:examens` : chaque code que les actions peuvent produire doit
 * avoir sa phrase, et un refus se dit toujours — une action qui échoue en silence se lit comme une panne.
 */

export const MESSAGES_OK: Readonly<Record<string, string>> = {
  cree: "L'examen est créé : sa grille est prête, il n'y a plus qu'à noter.",
  "cree-sans-grille": "L'examen est créé, sans grille : choisissez le verdict et, si vous l'avez, la note du procès-verbal.",
  enregistre: "Enregistré.",
  valide: "Examen validé : le niveau de la fiche est mis à jour. Le diplôme est prêt à être envoyé.",
  rouvert: "Examen rouvert : il peut de nouveau être modifié. Le niveau de la fiche, lui, n'a pas été baissé.",
  ajoutees: "Les lignes ajoutées depuis au Dictionnaire sont dans la grille.",
  "rien-a-ajouter": "La grille est déjà à jour avec le Dictionnaire : rien à ajouter.",
  diplome: "Le diplôme est envoyé dans le salon, avec la mention de la membre.",
  "diplome-sans-mention":
    "Le diplôme est posté dans le salon, mais Discord n'a pas notifié la membre : le bot n'a pas la permission de mentionner, ou elle n'est pas sur le serveur. Prévenez-la.",
};

export const MESSAGES_ERREUR: Readonly<Record<string, string>> = {
  introuvable: "Cet examen n'existe plus (supprimé entre-temps). Rien n'a été enregistré.",
  fiche: "Choisissez une fiche active dans la liste. Rien n'a été enregistré.",
  niveau: "Choisissez un niveau d'examen valide. Rien n'a été enregistré.",
  date: "La date de l'examen est illisible ou antérieure à 2015. Rien n'a été enregistré.",
  "date-future": "La date de l'examen ne peut pas être dans le futur : un examen se saisit une fois passé. Rien n'a été enregistré.",
  resultat: "Le résultat choisi n'est pas reconnu. Rien n'a été enregistré.",
  note: "La note saisie est illisible : un nombre de 0 à 20, avec une virgule ou un point et deux décimales au plus. Rien n'a été enregistré.",
  incomplet:
    "Les appréciations sont enregistrées, mais l'examen ne peut pas être validé tant que toutes les lignes de la grille ne sont pas notées.",
  "note-insuffisante":
    "Les appréciations sont enregistrées, mais l'examen n'est pas validé : la note n'atteint pas 10/20. Choisissez « À retravailler » ou « Nouvelle évaluation », ou corrigez les appréciations.",
  "grille-vide":
    "La grille est vide : le Dictionnaire ne contient encore aucune base ni aucune figure publiée pour ce niveau. Complétez-le, ou saisissez l'examen comme « déjà passé, sans grille ».",
  verrouille: "Cet examen est validé : il est verrouillé. Rouvrez-le d'abord pour le modifier ou le supprimer.",
  "non-valide": "Seul un examen validé a un diplôme.",
  "deja-ouvert": "Cet examen n'est pas validé : il est déjà ouvert (rouvert depuis un autre onglet, peut-être). Rien n'a changé.",
  "sans-grille": "Cet examen n'a pas de grille (examen déjà passé, repris sans détail) : il n'y a rien à compléter.",
  "deja-envoye": "Le diplôme a déjà été envoyé. Pour le renvoyer, cochez « Renvoyer » avant de valider le geste.",
  "envoi-en-cours":
    "Un envoi de ce diplôme vient d'avoir lieu ou est en cours (une autre personne, un autre onglet, un double clic). Patientez une minute, vérifiez le salon, puis recommencez si besoin.",
  "nom-imprimable":
    "Le nom de cette fiche ne contient aucune lettre que la police du diplôme sait dessiner (lettres latines seulement) : le diplôme partirait sans nom. Corrigez le nom de la fiche (Équipe & membres), puis recommencez.",
  "sans-compte":
    "Cette fiche n'a pas de compte Discord relié : le diplôme ne peut pas la mentionner. Reliez le compte (Équipe & membres, « Comptes Discord »), ou téléchargez le diplôme pour le poster à la main.",
  "diplome-configuration":
    "L'envoi est impossible : le salon des diplômes (DISCORD_SALON_DIPLOMES), le jeton du bot ou le serveur n'est pas réglé, ou désigne un salon que Discord ne connaît pas. Le détail est dans le journal du serveur (« [diplomes] »).",
  "diplome-permission":
    "Discord a refusé l'envoi : le bot doit pouvoir voir le salon des diplômes, y écrire et y joindre des fichiers.",
  "diplome-sans-fichier":
    "Discord a posté le message sans le diplôme (la permission « Joindre des fichiers » manque au bot dans ce salon). Rien n'est marqué comme envoyé : corrigez la permission et recommencez — supprimez d'abord le message du salon pour éviter un doublon.",
  "diplome-echec":
    "Discord n'a pas répondu comme prévu : le diplôme n'est pas marqué comme envoyé. Vérifiez d'abord le salon des diplômes (le message a pu arriver malgré tout), puis réessayez si besoin.",
  "diplome-etat":
    "Le diplôme n'a PAS été posté, mais la base n'a pas pu le remettre à « à envoyer » : l'examen paraît envoyé. Vérifiez le salon, puis cochez « Renvoyer » pour recommencer.",
  "diplome-image": "Le diplôme n'a pas pu être dessiné (fichier d'image ou de police manquant sur le serveur). Le détail est dans le journal (« [diplomes] »).",
  base: "La base a refusé l'enregistrement : rien n'a été enregistré. Réessayez.",
};

/** Les codes `?roles=` sont traduits par `lib/discord/niveaux-messages.ts`, comme sur la liste des fiches. */
