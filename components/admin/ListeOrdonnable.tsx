"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { reordonner } from "@/app/admin/actions";
import { calculerGlisser, deplacer, type EtatGlisser } from "@/lib/admin/ordre-core";

export interface LigneOrdonnable {
  id: number;
  /** Nom lu par un lecteur d'écran sur la poignée : « Déplacer « Katarina » ». */
  libelle: string;
  /** Rendu côté serveur : des `<td>` en forme « table », n'importe quoi en « liste ». */
  contenu: React.ReactNode;
}

/**
 * Liste réordonnable par glisser-déposer, pour l'ordre d'affichage du site.
 *
 * On saisit la ligne N'IMPORTE OÙ, sauf sur ses liens et boutons, qui gardent
 * leur clic. À la souris, elle part après quelques pixels de mouvement. Au doigt
 * ou au stylet, un glissement fait défiler la page, comme partout ailleurs : il
 * faut un appui long pour saisir la ligne — ou la poignée ⠿, qui saisit tout de suite.
 *
 * Pendant le glisser, l'ordre du DOM ne bouge PAS : la ligne suit le pointeur et
 * les autres s'écartent pour montrer où elle tombera (`calculerGlisser`). L'ordre
 * n'est posé qu'au lâcher. Réordonner le DOM à chaque franchissement faisait
 * sauter les lignes d'un cran à l'autre, et on ne voyait pas où l'on était.
 *
 * Au clavier : flèches haut et bas sur la poignée, Échap pendant un glisser.
 *
 * Le nouvel ordre s'affiche tout de suite et s'enregistre derrière. Un refus
 * remet l'ordre de la base et dit pourquoi : une liste qui aurait l'air
 * enregistrée sans l'être est le pire des cas, on la découvrirait sur le site.
 */

/** Ce qui garde son clic : on ne saisit pas la ligne par là. */
const INTERACTIFS = "a, button, input, select, textarea, label, summary, [contenteditable='true']";
/** Pixels de mouvement avant que la ligne parte, à la souris ou par la poignée. */
const SEUIL = 5;
/** Au doigt, hors poignée : durée d'appui pour saisir la ligne… */
const APPUI_LONG_MS = 250;
/** … et tremblement toléré pendant cet appui, au-delà duquel c'est un défilement. */
const TOLERANCE_APPUI = 8;

interface Session {
  id: number;
  libelle: string;
  pid: number;
  tactile: boolean;
  /** Doigt posé ailleurs que sur la poignée : il faut un appui long. */
  appuiLong: boolean;
  departX: number;
  departY: number;
  dernierY: number;
  engagee: boolean;
  /** Mesures prises à l'engagement, dans l'ordre affiché à cet instant. */
  ids: number[];
  hauts: number[];
  hauteurs: number[];
  /** Écart entre le pointeur et le haut de la ligne au moment de la saisie. */
  prise: number;
  /** Position du pointeur à l'engagement : au doigt, le défilement automatique attend qu'il en parte. */
  yEngagement: number;
  etat: EtatGlisser | null;
  minuteurAppui: number | null;
}

type Affichage = {
  id: number;
  translation: number;
  decalages: Record<number, number>;
  /** L'ordre visé : les numéros de position le suivent pendant le glisser. */
  ordre: number[];
} | null;

const AIDE =
  "Glisse une ligne pour changer l'ordre d'affichage sur le site (au doigt ou au stylet : appui long, ou la poignée ⠿) — ou flèches ↑ ↓ sur la poignée.";

export function ListeOrdonnable({
  ressource,
  lignes,
  forme,
  entetes = [],
  action = reordonner,
}: {
  ressource: string;
  lignes: LigneOrdonnable[];
  forme: "table" | "liste";
  entetes?: string[];
  /** L'enregistrement. Remplaçable pour éprouver le composant sans session admin. */
  action?: typeof reordonner;
}) {
  const idsServeur = lignes.map((l) => l.id);
  const signature = idsServeur.join(",");
  const parId = new Map(lignes.map((l) => [l.id, l]));

  const [ordre, setOrdre] = useState<number[]>(idsServeur);
  const [signatureVue, setSignatureVue] = useState(signature);
  const [glisse, setGlisse] = useState<Affichage>(null);
  const [enVol, setEnVol] = useState(0);
  const [attenteClavier, setAttenteClavier] = useState(false);
  const [message, setMessage] = useState<{ texte: string; erreur?: boolean } | null>(null);
  const [, demarrer] = useTransition();

  // La page se recharge après chaque enregistrement (et après une suppression) :
  // on reprend l'ordre du serveur, mais JAMAIS pendant un glisser, ni tant qu'un
  // enregistrement est en vol ou attend son départ — la réponse d'un envoi
  // intermédiaire écraserait l'ordre plus récent qu'on vient de poser.
  if (signature !== signatureVue && glisse === null && enVol === 0 && !attenteClavier) {
    setSignatureVue(signature);
    setOrdre(idsServeur);
  }

  const rangees = useRef(new Map<number, HTMLElement>());
  const poignees = useRef(new Map<number, HTMLButtonElement>());
  const corps = useRef<HTMLElement | null>(null);
  const conteneur = useRef<HTMLDivElement>(null);
  const ordreAffiche = useRef<number[]>(idsServeur);
  const session = useRef<Session | null>(null);
  const detacher = useRef<(() => void) | null>(null);
  const defilement = useRef<number | null>(null);
  const envolsEnCours = useRef(0);
  const minuteur = useRef<number | null>(null);
  const clavierAEnvoyer = useRef<{ ids: number[]; annonce: string } | null>(null);
  const aRefocaliser = useRef<number | null>(null);
  const [mouvementReduit] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  useLayoutEffect(() => {
    ordreAffiche.current = ordre;
    // Une ligne déplacée dans le DOM par React perd le focus : on le rend à sa
    // poignée, sinon la flèche suivante tombait dans le vide.
    const id = aRefocaliser.current;
    if (id === null) return;
    aRefocaliser.current = null;
    const bouton = poignees.current.get(id);
    if (bouton && document.activeElement !== bouton) bouton.focus({ preventScroll: true });
  });

  const visibles = ordre.filter((id) => parId.has(id));

  function enregistrer(nouvel: number[], annonce?: string) {
    envolsEnCours.current += 1;
    setEnVol((n) => n + 1);
    setMessage({ texte: annonce ? `${annonce} Enregistrement…` : "Enregistrement…" });
    demarrer(async () => {
      let texte: string;
      let erreur = false;
      try {
        const r = await action(ressource, nouvel);
        if (r.ok) {
          texte = annonce ? `${annonce} Ordre enregistré.` : "Ordre enregistré.";
        } else {
          texte = r.erreur;
          erreur = true;
        }
      } catch {
        texte = "Le serveur n'a pas répondu : l'ordre n'a pas été enregistré.";
        erreur = true;
      }
      envolsEnCours.current -= 1;
      if (erreur) {
        // Un glisser commencé pendant l'envoi a mesuré l'ordre refusé : on
        // l'abandonne plutôt que de le laisser poser un ordre qui n'existe pas.
        if (session.current) terminer(true);
        setOrdre(idsServeur);
        setSignatureVue(signature);
        setMessage({ texte, erreur });
      } else if (envolsEnCours.current > 0) {
        // D'autres envois attendent encore : « enregistré » serait prématuré.
        setMessage({ texte: "Enregistrement…" });
      } else {
        setMessage({ texte, erreur });
      }
      setEnVol((n) => n - 1);
    });
  }

  /**
   * Les flèches ne partent pas une à une : une touche maintenue répète vingt fois
   * par seconde, et chaque répétition aurait été un aller-retour au serveur, mis
   * en file derrière les autres. On envoie l'ordre final une demi-seconde après
   * la dernière touche — ou tout de suite si le focus quitte la liste, si un
   * glisser commence, ou si la liste disparaît.
   */
  function envoyerClavier() {
    if (minuteur.current !== null) window.clearTimeout(minuteur.current);
    minuteur.current = null;
    const envoi = clavierAEnvoyer.current;
    clavierAEnvoyer.current = null;
    if (!envoi) return;
    setAttenteClavier(false);
    enregistrer(envoi.ids, envoi.annonce);
  }

  // Les fonctions du glisser ne lisent que des refs : appelées depuis un
  // écouteur posé lors d'un rendu antérieur, elles voient l'état courant.

  function actualiser() {
    const s = session.current;
    if (!s?.engagee) return;
    const haut = corps.current?.getBoundingClientRect().top ?? 0;
    const etat = calculerGlisser(s.ids, s.hauts, s.hauteurs, s.ids.indexOf(s.id), s.dernierY - haut - s.prise);
    s.etat = etat;
    setGlisse({ id: s.id, translation: etat.translation, decalages: etat.decalages, ordre: etat.ordre });
  }

  // Près du bord de la fenêtre, la page défile d'elle-même : sans cela, une
  // ligne ne pourrait jamais aller plus loin que l'écran.
  function defiler() {
    const s = session.current;
    if (!s?.engagee) {
      defilement.current = null;
      return;
    }
    const marge = 60;
    const y = s.dernierY;
    const vitesse =
      y < marge ? -(marge - y) / 4 : y > window.innerHeight - marge ? (y - window.innerHeight + marge) / 4 : 0;
    if (vitesse !== 0) {
      window.scrollBy(0, vitesse);
      actualiser();
    }
    defilement.current = requestAnimationFrame(defiler);
  }

  function engager(s: Session) {
    if (s.minuteurAppui !== null) window.clearTimeout(s.minuteurAppui);
    s.minuteurAppui = null;
    s.ids = ordreAffiche.current.filter((id) => rangees.current.has(id));
    if (!s.ids.includes(s.id)) {
      terminer(true);
      return;
    }
    const haut = corps.current?.getBoundingClientRect().top ?? 0;
    s.hauts = [];
    s.hauteurs = [];
    for (const id of s.ids) {
      const r = rangees.current.get(id)!.getBoundingClientRect();
      s.hauts.push(r.top - haut);
      s.hauteurs.push(r.height);
    }
    s.prise = s.departY - haut - s.hauts[s.ids.indexOf(s.id)];
    s.yEngagement = s.dernierY;
    s.engagee = true;
    document.documentElement.classList.add("qp-glisser-en-cours");
    poignees.current.get(s.id)?.focus({ preventScroll: true });
    if (s.appuiLong) navigator.vibrate?.(15);
    setMessage(null);
    actualiser();
    // L'appui long engage sous un doigt IMMOBILE : défiler tout de suite près
    // d'un bord ferait traverser la liste à la ligne sans que le doigt bouge, et
    // le lâcher l'enregistrerait. Il attend un vrai mouvement (voir `bouger`).
    if (!s.appuiLong) defilement.current = requestAnimationFrame(defiler);
  }

  function terminer(annuler: boolean) {
    const s = session.current;
    session.current = null;
    detacher.current?.();
    detacher.current = null;
    if (defilement.current !== null) cancelAnimationFrame(defilement.current);
    defilement.current = null;
    if (!s) return;
    if (s.minuteurAppui !== null) window.clearTimeout(s.minuteurAppui);
    if (!s.engagee) return;

    document.documentElement.classList.remove("qp-glisser-en-cours");
    setGlisse(null);
    const nouvel = s.etat?.ordre ?? s.ids;
    const change = nouvel.join(",") !== s.ids.join(",");
    if (annuler) {
      if (change) setMessage({ texte: "Déplacement annulé." });
      return;
    }
    if (!change) return;
    setOrdre(nouvel);
    aRefocaliser.current = s.id;
    enregistrer(nouvel, `« ${s.libelle} » : position ${nouvel.indexOf(s.id) + 1} sur ${nouvel.length}.`);
  }

  useEffect(
    () => () => {
      const s = session.current;
      session.current = null;
      detacher.current?.();
      if (s?.minuteurAppui) window.clearTimeout(s.minuteurAppui);
      if (s?.engagee) document.documentElement.classList.remove("qp-glisser-en-cours");
      if (defilement.current !== null) cancelAnimationFrame(defilement.current);
      if (minuteur.current !== null) window.clearTimeout(minuteur.current);
      // Quitter la page dans la demi-seconde qui suit une flèche ne doit pas
      // perdre le déplacement : il part quand même.
      const envoi = clavierAEnvoyer.current;
      clavierAEnvoyer.current = null;
      if (envoi) void action(ressource, envoi.ids);
    },
    [action, ressource],
  );

  function saisir(e: React.PointerEvent<HTMLElement>, ligne: LigneOrdonnable) {
    if (e.button !== 0 || !e.isPrimary || session.current) return;
    const cible = e.target as HTMLElement;
    const parPoignee = cible.closest("[data-poignee]") !== null;
    if (!parPoignee && cible.closest(INTERACTIFS)) return;

    // Le stylet se comporte comme le doigt : sur la ligne, le navigateur le
    // prend pour un défilement, qui annulerait le glisser aussitôt commencé.
    const tactile = e.pointerType !== "mouse";
    const appuiLong = tactile && !parPoignee;
    if (!appuiLong) {
      // Ni sélection de texte à la souris, ni défilement par la poignée.
      e.preventDefault();
      if (parPoignee) {
        // Sans preventScroll, une poignée à moitié hors de l'écran faisait
        // sauter la page sous le pointeur au moment de la saisir.
        poignees.current.get(ligne.id)?.focus({ preventScroll: true });
      } else {
        // Un clic sur le texte d'une ligne ne donne PAS le focus à sa poignée
        // (`engager` le fait si le glisser part vraiment) : les flèches servant
        // ensuite à faire défiler la page auraient déplacé la ligne. Et comme
        // preventDefault bloque le changement de focus habituel, une poignée
        // focalisée plus tôt le garderait : on le lui retire.
        const actif = document.activeElement;
        if (actif instanceof HTMLElement && actif.matches("[data-poignee]") && conteneur.current?.contains(actif)) {
          actif.blur();
        }
      }
    }
    envoyerClavier();

    const s: Session = {
      id: ligne.id,
      libelle: ligne.libelle,
      pid: e.pointerId,
      tactile,
      appuiLong,
      departX: e.clientX,
      departY: e.clientY,
      dernierY: e.clientY,
      engagee: false,
      ids: [],
      hauts: [],
      hauteurs: [],
      prise: 0,
      yEngagement: 0,
      etat: null,
      minuteurAppui: null,
    };
    session.current = s;

    // Écouté sur la FENÊTRE : le pointeur sort vite de la ligne, et une ligne
    // déplacée dans le DOM perd sa capture du pointeur.
    const bouger = (ev: PointerEvent) => {
      if (ev.pointerId !== s.pid) return;
      // Plus aucun bouton enfoncé : le relâchement s'est perdu (menu
      // contextuel, autre fenêtre). Sans cela la ligne suivait le simple
      // survol, et le clic suivant, n'importe où, enregistrait l'ordre.
      if (!s.tactile && ev.buttons === 0) {
        terminer(true);
        return;
      }
      s.dernierY = ev.clientY;
      if (!s.engagee) {
        const distance = Math.hypot(ev.clientX - s.departX, ev.clientY - s.departY);
        if (s.appuiLong) {
          // Le doigt a bougé avant la fin de l'appui : c'est un défilement.
          if (distance > TOLERANCE_APPUI) terminer(true);
          return;
        }
        // Rien ne bouge avant quelques pixels de vrai mouvement : un simple
        // clic ne doit ni déplacer, ni faire défiler, ni enregistrer.
        if (distance >= SEUIL) engager(s);
        return;
      }
      // Les navigateurs livrent déjà au plus un mouvement par image.
      actualiser();
      if (defilement.current === null && Math.abs(ev.clientY - s.yEngagement) > TOLERANCE_APPUI) {
        defilement.current = requestAnimationFrame(defiler);
      }
    };
    // La page qui défile sous un pointeur immobile (molette, flèches) ne produit
    // aucun mouvement du pointeur : sans cela, la ligne partait avec la page et
    // le lâcher tombait à une place périmée.
    const defile = () => {
      if (s.engagee) actualiser();
    };
    const lacher = (ev: PointerEvent) => {
      if (ev.pointerId === s.pid) terminer(ev.type === "pointercancel");
    };
    const touche = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && s.engagee) {
        ev.preventDefault();
        terminer(true);
      }
    };
    const perdu = () => terminer(true);
    const menu = (ev: MouseEvent) => {
      if (s.engagee || !s.tactile) ev.preventDefault();
    };
    // Une fois la ligne saisie au doigt, la page ne doit plus défiler sous lui.
    const bloquer = (ev: TouchEvent) => {
      if (s.engagee && ev.cancelable) ev.preventDefault();
    };

    window.addEventListener("pointermove", bouger);
    window.addEventListener("pointerup", lacher);
    window.addEventListener("pointercancel", lacher);
    window.addEventListener("keydown", touche);
    window.addEventListener("blur", perdu);
    window.addEventListener("contextmenu", menu);
    if (tactile) window.addEventListener("touchmove", bloquer, { passive: false });
    window.addEventListener("scroll", defile, { passive: true, capture: true });
    detacher.current = () => {
      window.removeEventListener("scroll", defile, { capture: true });
      window.removeEventListener("pointermove", bouger);
      window.removeEventListener("pointerup", lacher);
      window.removeEventListener("pointercancel", lacher);
      window.removeEventListener("keydown", touche);
      window.removeEventListener("blur", perdu);
      window.removeEventListener("contextmenu", menu);
      window.removeEventListener("touchmove", bloquer);
    };

    if (appuiLong) {
      s.minuteurAppui = window.setTimeout(() => {
        s.minuteurAppui = null;
        if (session.current === s && !s.engagee) engager(s);
      }, APPUI_LONG_MS);
    }
  }

  function poignee(ligne: LigneOrdonnable, position: number) {
    const id = ligne.id;
    return (
      <span className="flex items-center gap-2">
        <button
          type="button"
          data-poignee
          ref={(el) => {
            if (el) poignees.current.set(id, el);
            else poignees.current.delete(id);
          }}
          aria-label={`Déplacer « ${ligne.libelle} », position ${position} sur ${visibles.length}`}
          title="Glisser pour changer l'ordre (ou flèches ↑ ↓)"
          className="touch-none select-none rounded px-1.5 py-1 text-lg leading-none text-greypearl hover:bg-rose/40 hover:text-or-deep focus-visible:outline focus-visible:outline-or-deep"
          onBlur={() => {
            // Attendre un tour : si le focus revient sur une poignée de la liste
            // (ligne déplacée puis refocalisée), ce n'est pas un départ.
            window.setTimeout(() => {
              if (!conteneur.current?.contains(document.activeElement)) envoyerClavier();
            }, 0);
          }}
          onKeyDown={(e) => {
            // Même un appui pas encore engagé bloque les flèches : sinon le
            // glisser mesurerait un ordre en train de changer sous lui.
            if (session.current) return;
            const sens = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
            if (sens === 0) return;
            e.preventDefault();
            const de = ordre.indexOf(id);
            const vers = de + sens;
            if (vers < 0 || vers >= ordre.length) return;
            const nouvel = deplacer(ordre, de, vers);
            const annonce = `« ${ligne.libelle} » : position ${vers + 1} sur ${nouvel.length}.`;
            setOrdre(nouvel);
            aRefocaliser.current = id;
            clavierAEnvoyer.current = { ids: nouvel, annonce };
            setAttenteClavier(true);
            setMessage({ texte: annonce });
            if (minuteur.current !== null) window.clearTimeout(minuteur.current);
            minuteur.current = window.setTimeout(envoyerClavier, 500);
          }}
        >
          ⠿
        </button>
        <span className="w-5 text-right text-xs tabular-nums text-greypearl" aria-hidden>
          {position}
        </span>
      </span>
    );
  }

  /** La ligne tirée suit le pointeur ; les autres glissent vers leur future place. */
  function style(id: number): React.CSSProperties | undefined {
    if (!glisse) return undefined;
    if (id === glisse.id) {
      return { transform: `translateY(${glisse.translation}px)`, position: "relative", zIndex: 20 };
    }
    return {
      transform: `translateY(${glisse.decalages[id] ?? 0}px)`,
      transition: mouvementReduit ? undefined : "transform 160ms ease",
    };
  }

  // La ligne tirée perd le fond du survol : `hover:bg-haze/20` l'emportait sur
  // `bg-surface`, et le texte des lignes recouvertes transparaissait.
  // Les liens gardent le menu d'appui long d'iOS, que la ligne coupe pour elle.
  const classeLigne = (id: number) =>
    glisse?.id === id
      ? "cursor-grabbing bg-surface shadow-2xl ring-1 ring-or/60"
      : "cursor-grab hover:bg-rose/20 [-webkit-touch-callout:none] [&_a]:[-webkit-touch-callout:default]";
  const refDe = (id: number) => (el: HTMLElement | null) => {
    if (el) rangees.current.set(id, el);
    else rangees.current.delete(id);
  };
  /** Numéro affiché : pendant le glisser, celui de la place visée. */
  const rang = (id: number, i: number) => {
    const k = glisse ? glisse.ordre.indexOf(id) : -1;
    return k >= 0 ? k + 1 : i + 1;
  };

  // L'aide et le message occupent la MÊME cellule, l'aide restant invisible sous
  // un message : la ligne garde sa hauteur. Un message plus court que l'aide
  // (qui passe sur deux lignes à l'étroit) faisait remonter toute la liste à la
  // saisie, et la ligne tirée se décalait sous le doigt.
  const statut = (
    <p
      role="status"
      aria-live="polite"
      className={`grid min-h-5 text-xs ${message?.erreur ? "text-danger" : "text-greypearl"}`}
    >
      <span className={`col-start-1 row-start-1 ${message ? "invisible" : ""}`}>{AIDE}</span>
      {message && <span className="col-start-1 row-start-1">{message.texte}</span>}
    </p>
  );

  if (forme === "liste") {
    return (
      <div ref={conteneur}>
        {statut}
        <ul ref={corps as React.RefObject<HTMLUListElement>} className="qp-card mt-2 divide-y divide-or/10">
          {visibles.map((id, i) => {
            const ligne = parId.get(id)!;
            return (
              <li
                key={id}
                ref={refDe(id)}
                style={style(id)}
                onPointerDown={(e) => saisir(e, ligne)}
                className={`flex items-center gap-3 p-4 ${classeLigne(id)}`}
              >
                {poignee(ligne, rang(id, i))}
                <div className="min-w-0 flex-1">{ligne.contenu}</div>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  return (
    <div ref={conteneur}>
      {statut}
      <div className="qp-card mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-or/20 text-greypearl">
              <th className="w-20 px-3 py-3">
                <span className="sr-only">Ordre</span>
              </th>
              {entetes.map((e, i) => (
                <th key={i} className="px-5 py-3 font-medium uppercase tracking-wider">
                  {e}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={corps as React.RefObject<HTMLTableSectionElement>}>
            {visibles.map((id, i) => {
              const ligne = parId.get(id)!;
              return (
                <tr
                  key={id}
                  ref={refDe(id)}
                  style={style(id)}
                  onPointerDown={(e) => saisir(e, ligne)}
                  className={`border-b border-or/10 ${classeLigne(id)}`}
                >
                  <td className="px-3 py-3">{poignee(ligne, rang(id, i))}</td>
                  {ligne.contenu}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
