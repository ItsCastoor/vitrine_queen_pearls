import { libelleSemaine } from "@/lib/dates";
import { PRESENCES_REQUISES } from "@/lib/presences/core";
import type { IssueChance } from "@/lib/presences/suivi";
import type { FicheSuivi } from "@/lib/presences/suivi-queries";
import type { EssaiSuivi, ProgressionChance } from "./calculs";

/**
 * Les petits tableaux à côté du tableau de suivi : membres en essai, deuxièmes
 * chances, recalées, départs. Lecture seule : les dates se règlent sur la fiche
 * (« Équipe & membres »), les deuxièmes chances depuis la vue « Semaine ».
 */

/** « 05/10/2026 ». */
export function dateCourte(iso: string | null): string {
  return iso ? `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—";
}

function Bloc({ titre, nombre, children }: { titre: string; nombre: number; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-gold/20 p-4">
      <h3 className="qp-overline flex items-baseline justify-between gap-2">
        <span>{titre}</span>
        <span className="text-mist tabular-nums">{nombre}</span>
      </h3>
      {nombre === 0 ? <p className="mt-3 text-sm text-mist">Aucune.</p> : <div className="mt-3 overflow-x-auto">{children}</div>}
    </section>
  );
}

const th = "py-1 pr-3 text-left text-[10px] font-normal uppercase tracking-wider text-mist";
const td = "py-1.5 pr-3 align-top";

export function TableauEssais({ essais }: { essais: EssaiSuivi[] }) {
  return (
    <Bloc titre="Membres en essai" nombre={essais.length}>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th scope="col" className={th}>Nom</th>
            <th scope="col" className={th}>Arrivée</th>
            <th scope="col" className={th}>Fin d&apos;essai</th>
            <th scope="col" className={th}>Activités</th>
          </tr>
        </thead>
        <tbody>
          {essais.map((e) => (
            <tr key={e.fiche.id} className="border-t border-gold/10">
              <th scope="row" className={`${td} font-normal text-ink`}>
                {e.fiche.nom}
                {!e.enCours && (
                  <span className="block text-[11px] text-danger">
                    Essai terminé : à valider (videz la date sur la fiche) ou recaler
                  </span>
                )}
              </th>
              <td className={`${td} whitespace-nowrap text-mist`}>{dateCourte(e.fiche.arriveeLe)}</td>
              <td className={`${td} whitespace-nowrap text-mist`}>{dateCourte(e.fiche.essaiJusquAu)}</td>
              <td className={`${td} text-ink`}>
                {e.horsBorne ? (
                  // Pas de chiffre : « 0 » serait faux, et c'est sur lui qu'on valide ou qu'on recale.
                  <span className="text-mist" title="Les présences ne se comptent que sur l'année écoulée">
                    <span className="text-[11px]">{"non compté : essai terminé il y a plus d'un an"}</span>
                  </span>
                ) : e.faites === null ? (
                  <span className="text-mist" title="Renseignez la date d'arrivée sur la fiche">
                    ? <span className="text-[11px]">(arrivée inconnue)</span>
                  </span>
                ) : (
                  <>
                    <span className="tabular-nums">{e.faites}</span>
                    {e.aVenir ? <span className="block text-[11px] text-mist">{`+ ${e.aVenir} annoncée${e.aVenir > 1 ? "s" : ""}`}</span> : null}
                    {/* Un essai plus ancien que la borne n'est pas compté en entier : le dire,
                        c'est sur ce chiffre que l'essai se valide. */}
                    {e.depuis && <span className="block text-[11px] text-mist">{`compté depuis le ${dateCourte(e.depuis)}`}</span>}
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Bloc>
  );
}

const ISSUES: Record<IssueChance, { texte: string; signe: string; classe: string }> = {
  "a-venir": { texte: "à venir", signe: "·", classe: "text-mist" },
  "en-cours": { texte: "en cours", signe: "…", classe: "text-mist" },
  reussie: { texte: "réussie", signe: "✓", classe: "text-gold-light" },
  echouee: { texte: "échouée", signe: "✗", classe: "text-danger" },
};

export interface ChanceAffichee {
  staffId: number;
  nom: string;
  lundi: string;
  progression: ProgressionChance;
}

export function TableauChances({ chances }: { chances: ChanceAffichee[] }) {
  return (
    <Bloc titre="Deuxièmes chances" nombre={chances.length}>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th scope="col" className={th}>Nom</th>
            <th scope="col" className={th}>Semaine</th>
            <th scope="col" className={th}>Faites</th>
            <th scope="col" className={th}>Issue</th>
          </tr>
        </thead>
        <tbody>
          {chances.map((c) => {
            const issue = ISSUES[c.progression.issue];
            return (
              <tr key={`${c.staffId}-${c.lundi}`} className="border-t border-gold/10">
                <th scope="row" className={`${td} font-normal text-ink`}>{c.nom}</th>
                <td className={`${td} text-mist`}>{libelleSemaine(c.lundi)}</td>
                <td className={`${td} whitespace-nowrap tabular-nums text-ink`}>
                  {`${c.progression.faites}/${PRESENCES_REQUISES}`}
                  {c.progression.aVenir > 0 && (
                    <span className="block text-[11px] text-mist">{`+ ${c.progression.aVenir} annoncée${c.progression.aVenir > 1 ? "s" : ""}`}</span>
                  )}
                </td>
                <td className={`${td} whitespace-nowrap ${issue.classe}`}>
                  <span aria-hidden>{issue.signe} </span>
                  {issue.texte}
                  {c.progression.impossible && (
                    <span className="block text-[11px] text-mist">moins de {PRESENCES_REQUISES} activités au programme</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Bloc>
  );
}

export function TableauDeparts({ titre, fiches }: { titre: string; fiches: FicheSuivi[] }) {
  return (
    <Bloc titre={titre} nombre={fiches.length}>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th scope="col" className={th}>Nom</th>
            <th scope="col" className={th}>Date</th>
          </tr>
        </thead>
        <tbody>
          {fiches.map((f) => (
            <tr key={f.id} className="border-t border-gold/10">
              <th scope="row" className={`${td} font-normal text-ink`}>{f.nom}</th>
              <td className={`${td} whitespace-nowrap text-mist`}>{dateCourte(f.departLe)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Bloc>
  );
}
