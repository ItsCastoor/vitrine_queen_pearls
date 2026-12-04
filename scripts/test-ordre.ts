import {
  calculerGlisser,
  deplacer,
  indexDInsertion,
  lireIdentifiants,
  memesIdentifiants,
} from "@/lib/admin/ordre-core";

let ko = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "OK   " : "ECHEC"}  ${label}${detail ? "  " + detail : ""}`);
  if (!ok) ko++;
};

console.log("DEPLACER");
check("vers le bas", deplacer(["a", "b", "c", "d"], 0, 2).join("") === "bcad");
check("vers le haut", deplacer(["a", "b", "c", "d"], 3, 1).join("") === "adbc");
check("sur place", deplacer(["a", "b", "c"], 1, 1).join("") === "abc");
check("au-dela de la fin : borne a la fin", deplacer(["a", "b", "c"], 0, 9).join("") === "bca");
check("index de depart invalide : copie intacte", deplacer(["a", "b"], 5, 0).join("") === "ab");
{
  const source = ["a", "b"];
  deplacer(source, 0, 1);
  check("ne modifie pas la liste recue", source.join("") === "ab");
}

console.log("\nGLISSER : POSITION D'INSERTION");
{
  // Dispose les lignes de haut en bas selon l'ordre courant.
  const disposer = (ordre: string[], hauteurs: Record<string, number>) => {
    let y = 0;
    const boites = new Map<string, { haut: number; hauteur: number }>();
    for (const id of ordre) {
      boites.set(id, { haut: y, hauteur: hauteurs[id] });
      y += hauteurs[id];
    }
    return boites;
  };
  // Simule un glisser pixel par pixel, comme le composant : a chaque mouvement,
  // index d'insertion calcule sur les AUTRES lignes, dans la disposition du moment.
  const glisser = (ordreInitial: string[], hauteurs: Record<string, number>, tiree: string, de: number, a: number) => {
    let ordre = [...ordreInitial];
    let changements = 0;
    let dernierSens = 0;
    let allerRetour = false;
    const pas = a > de ? 1 : -1;
    for (let y = de; y !== a + pas; y += pas) {
      const boites = disposer(ordre, hauteurs);
      const autres = ordre.filter((x) => x !== tiree).map((x) => boites.get(x)!);
      const vers = indexDInsertion(y, autres);
      const actuel = ordre.indexOf(tiree);
      if (vers !== actuel) {
        const sens = Math.sign(vers - actuel);
        if (dernierSens !== 0 && sens !== dernierSens) allerRetour = true;
        dernierSens = sens;
        ordre = deplacer(ordre, actuel, vers);
        changements++;
      }
    }
    return { ordre, changements, allerRetour };
  };

  const hauteurs = { a: 40, b: 100, c: 60, d: 40 };
  const bas = glisser(["a", "b", "c", "d"], hauteurs, "a", 20, 239);
  check("une ligne courte glissee sur des lignes hautes descend jusqu'en bas", bas.ordre.join("") === "bcda", bas.ordre.join(""));
  check("sans aucun va-et-vient", !bas.allerRetour);
  check("un echange par ligne franchie, pas plus", bas.changements === 3, String(bas.changements));

  const haut = glisser(["a", "b", "c", "d"], hauteurs, "b", 90, 0);
  check("une ligne haute remonte en tete", haut.ordre.join("") === "bacd", haut.ordre.join(""));
  check("toujours sans va-et-vient", !haut.allerRetour);

  // Le cas qui oscillait avec « la ligne sous le pointeur » : pointeur immobile
  // juste apres le haut d'une ligne haute.
  const ordre = ["a", "b"];
  const boites = disposer(ordre, { a: 40, b: 100 });
  const v1 = indexDInsertion(45, [boites.get("b")!]);
  const apres = deplacer(ordre, 0, v1);
  const boites2 = disposer(apres, { a: 40, b: 100 });
  const v2 = indexDInsertion(45, [boites2.get("b")!]);
  check("pointeur immobile : la disposition ne rebascule pas", apres.indexOf("a") === v2);

  check("pointeur au-dessus de tout : en tete", indexDInsertion(-500, [{ haut: 0, hauteur: 50 }, { haut: 50, hauteur: 50 }]) === 0);
  check("pointeur sous tout : en fin", indexDInsertion(5000, [{ haut: 0, hauteur: 50 }, { haut: 50, hauteur: 50 }]) === 2);
}

console.log("\nGLISSER CONTINU : LA LIGNE SUIT LE POINTEUR, LES AUTRES S'ECARTENT");
{
  // A 40, B 100, C 60, D 40 — accolees a partir de y = 10.
  const ids = [1, 2, 3, 4];
  const hauteurs = [40, 100, 60, 40];
  const hauts = [10, 50, 150, 210];

  const immobile = calculerGlisser(ids, hauts, hauteurs, 0, 10);
  check("sans mouvement : meme place, rien ne bouge",
        immobile.vers === 0 && immobile.translation === 0 && Object.values(immobile.decalages).every((d) => d === 0));

  const unPeu = calculerGlisser(ids, hauts, hauteurs, 0, 60);
  check("la ligne tiree suit le pointeur au pixel pres", unPeu.translation === 50, String(unPeu.translation));
  // B tassee occupe 10-110, milieu 60 : le haut de A doit le DEPASSER.
  check("tant que son haut n'a pas passe le milieu de B, rien ne s'ecarte",
        unPeu.vers === 0 && unPeu.decalages[2] === 0, JSON.stringify(unPeu.decalages));

  const passeB = calculerGlisser(ids, hauts, hauteurs, 0, 61);
  check("haut au-dela du milieu de B : B remonte de la hauteur de A",
        passeB.vers === 1 && passeB.decalages[2] === -40 && passeB.decalages[3] === 0, JSON.stringify(passeB.decalages));
  check("et l'ordre vise est B, A, C, D", passeB.ordre.join(",") === "2,1,3,4");

  // Le defaut releve : lacher sans bouger echangeait une ligne plus haute que sa voisine.
  check("sans mouvement, chaque ligne reste a sa place, quelles que soient les hauteurs",
        ids.every((_, de) => calculerGlisser(ids, hauts, hauteurs, de, hauts[de]).vers === de));
  {
    // Liste « liste » : divide-y laisse la derniere ligne 1 px plus courte.
    const h = [57, 57, 57, 56];
    const y = [0, 57, 114, 171];
    check("lignes 57/57/57/56 immobiles : aucun echange",
          [0, 1, 2, 3].every((de) => calculerGlisser(ids, y, h, de, y[de]).vers === de));
    check("partenaire avec URL (76 px) au-dessus d'un sans URL (56 px), immobile : aucun echange",
          calculerGlisser([1, 2], [0, 76], [76, 56], 0, 0).vers === 0);
  }
  {
    // Seuils symetriques : lignes egales de 50 px, on tire B.
    const e = [1, 2, 3, 4];
    const y = [0, 50, 100, 150];
    const h = [50, 50, 50, 50];
    const vers = (dy: number) => calculerGlisser(e, y, h, 1, 50 + dy).vers;
    // Seuil a la moitie de la voisine (25 px) dans les deux sens ; au pixel d'egalite
    // exacte, l'inegalite stricte tranche d'un cote ou de l'autre.
    check("vers le bas : 24 px ne suffisent pas, 26 px oui", vers(24) === 1 && vers(26) === 2, `${vers(24)} ${vers(26)}`);
    check("vers le haut : meme seuil, -24 px ne suffit pas, -26 px oui", vers(-24) === 1 && vers(-26) === 0, `${vers(-24)} ${vers(-26)}`);
    check("un tremblement de 8 px ne deplace rien", [-8, -4, 0, 4, 8].every((d) => vers(d) === 1));
  }

  const tout = calculerGlisser(ids, hauts, hauteurs, 0, 10_000);
  // Liste de 10 a 250 : le haut de A (40) ne descend pas sous 210, soit 200 de plus qu'au depart.
  check("tiree tout en bas : bornee a la liste, pas au-dela",
        tout.translation === 200 && tout.vers === 3, `${tout.translation} ${tout.vers}`);
  check("les autres ont toutes remonte de 40", [2, 3, 4].every((id) => tout.decalages[id] === -40));

  const enHaut = calculerGlisser(ids, hauts, hauteurs, 3, -500);
  check("tiree au-dessus de tout : bornee au haut de la liste, en tete",
        enHaut.vers === 0 && enHaut.translation === 10 - 210 && enHaut.ordre.join(",") === "4,1,2,3");
  check("les autres descendent de la hauteur de D", [1, 2, 3].every((id) => enHaut.decalages[id] === 40));

  // Balayage complet : la place visee ne revient jamais en arriere quand le
  // pointeur descend — c'est une fonction du seul pointeur.
  let precedent = -1;
  let monotone = true;
  for (let h = -100; h <= 400; h++) {
    const v = calculerGlisser(ids, hauts, hauteurs, 1, h).vers;
    if (v < precedent) monotone = false;
    precedent = v;
  }
  check("en descendant pixel par pixel, la place visee ne recule jamais", monotone);

  // Les positions finales (haut + decalage) forment une liste accolee, sans trou ni chevauchement.
  const milieu = calculerGlisser(ids, hauts, hauteurs, 1, 130);
  let attendu = 10;
  let accolees = true;
  for (const id of milieu.ordre) {
    const i = ids.indexOf(id);
    if (id !== 2 && hauts[i] + milieu.decalages[id] !== attendu) accolees = false;
    attendu += hauteurs[i];
  }
  check("les autres lignes restent accolees autour de la place laissee a la ligne tiree",
        accolees, `ordre ${milieu.ordre.join(",")}`);
}

console.log("\nLISTE RECUE CONTRE LA BASE");
check("memes lignes, autre ordre : acceptee", memesIdentifiants([3, 1, 2], [1, 2, 3]));
check("une ligne ajoutee depuis : refusee", !memesIdentifiants([1, 2], [1, 2, 3]));
check("une ligne supprimee depuis : refusee", !memesIdentifiants([1, 2, 3], [1, 2]));
check("un doublon qui masque un oubli : refuse", !memesIdentifiants([1, 1, 2], [1, 2, 3]));
check("un identifiant etranger : refuse", !memesIdentifiants([1, 2, 9], [1, 2, 3]));
check("deux listes vides : acceptees", memesIdentifiants([], []));

console.log("\nIDENTIFIANTS VENUS DU NAVIGATEUR");
check("entiers positifs : lus", lireIdentifiants([4, 1, 7])?.join(",") === "4,1,7");
check("pas un tableau : refuse", lireIdentifiants("1,2") === null);
check("texte dans la liste : refuse", lireIdentifiants([1, "2"]) === null);
check("zero ou negatif : refuse", lireIdentifiants([0, 1]) === null && lireIdentifiants([-1]) === null);
check("decimal : refuse", lireIdentifiants([1.5]) === null);
check("au-dela des entiers surs : refuse", lireIdentifiants([2 ** 53]) === null);
check("liste demesuree : refusee", lireIdentifiants(Array.from({ length: 10_001 }, (_, i) => i + 1)) === null);

console.log("");
console.log(ko === 0 ? "=> TOUT PASSE" : `=> ${ko} ECHEC(S)`);
process.exit(ko === 0 ? 0 : 1);
