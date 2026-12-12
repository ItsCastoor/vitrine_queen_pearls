import Link from "next/link";
import { notFound } from "next/navigation";
import { getResource } from "@/lib/admin/registry";
import { listRows } from "@/lib/admin/queries";
import { deleteResource, resynchroniserRoles } from "@/app/admin/actions";
import { DeleteButton } from "@/components/admin/DeleteButton";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { AVERTISSEMENTS_ROLES } from "@/lib/discord/niveaux-messages";
import { ListeOrdonnable } from "@/components/admin/ListeOrdonnable";
import { formatDate } from "@/lib/format";
import { requirePermission } from "@/lib/auth/permissions";
import type { ModuleKey } from "@/lib/auth/permissions";
import { OngletsSororite } from "@/components/admin/OngletsSororite";
import { nombrePropositionsEnAttente } from "@/lib/membre/queries";
import { messageDe } from "@/lib/messages";

export const dynamic = "force-dynamic";

function renderCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  if (value instanceof Date) return formatDate(value);
  const s = String(value);
  // Une colonne de jour (`mode: "string"`, ex. l'arrivée d'une fiche) arrive en ISO brut.
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return formatDate(`${s}T12:00:00`);
  return s.length > 60 ? s.slice(0, 60) + "…" : s;
}

export default async function ResourceListPage({
  params,
  searchParams,
}: {
  params: Promise<{ resource: string }>;
  searchParams: Promise<{ roles?: string; sync?: string }>;
}) {
  const { resource: resourceKey } = await params;
  const { roles, sync } = await searchParams;
  // « Resynchroniser les rôles » rend « traitées-échecs » : deux nombres, rien d'autre ne passe.
  const bilanSync = /^(\d{1,5})-(\d{1,5})$/.exec(sync ?? "");
  const resource = getResource(resourceKey);
  if (!resource) notFound();

  await requirePermission(resourceKey as ModuleKey);

  const rows = await listRows(resourceKey);
  const avertissementRoles = resourceKey === "staff" ? messageDe(AVERTISSEMENTS_ROLES, roles) : null;

  // Une colonne qui est un choix s'affiche par son LIBELLÉ (« Débutant »), pas par sa valeur
  // enregistrée (`debutant`).
  const cellule = (colonne: string, valeur: unknown): string => {
    const option = resource.fields
      .find((f) => f.name === colonne)
      ?.options?.find((o) => o.value === String(valeur));
    return option && valeur !== "" && valeur != null ? option.label : renderCell(valeur);
  };

  // « Équipe » a des onglets : les fiches, et l'espace membre. Sans la table des
  // propositions (script pas encore lancé), l'onglet s'affiche sans pastille.
  const enAttente = resourceKey === "staff" ? await nombrePropositionsEnAttente().catch(() => 0) : 0;

  const actions = (id: number) => (
    <div className="flex items-center justify-end gap-4">
      <Link href={`/admin/${resourceKey}/${id}`} className="text-xs text-or-deep underline">
        Modifier
      </Link>
      <DeleteButton action={deleteResource.bind(null, resourceKey, String(id))} />
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="qp-overline mb-1">Gestion</p>
          <h1 className="qp-title text-4xl text-ink">{resource.label}</h1>
        </div>
        {resource.canCreate !== false && (
          <Link href={`/admin/${resourceKey}/new`} className="qp-btn qp-btn--solid">
            + Ajouter
          </Link>
        )}
      </div>

      {resourceKey === "staff" && <OngletsSororite actif="fiches" enAttente={enAttente} />}

      {resourceKey === "staff" && (
        <form action={resynchroniserRoles} className="mt-6 flex flex-wrap items-center gap-4">
          <BoutonEnvoi className="qp-btn !px-5 !py-2" enCours="Resynchronisation…">
            Resynchroniser les rôles
          </BoutonEnvoi>
          <p className="text-xs text-greypearl">
            Remet les rôles Discord de niveau de toutes les fiches actives, reliées et classées d&apos;accord avec leur niveau.
          </p>
        </form>
      )}

      {bilanSync && (
        <p role="status" className="mt-4 rounded border border-or/30 bg-nacre px-4 py-3 text-sm text-ink">
          Rôles de niveau : {bilanSync[1]} fiche{Number(bilanSync[1]) > 1 ? "s" : ""} traitée{Number(bilanSync[1]) > 1 ? "s" : ""},{" "}
          {bilanSync[2] === "0" ? "aucun échec" : `${bilanSync[2]} en échec`}.
        </p>
      )}

      {avertissementRoles && (
        <p role="alert" className="mt-4 rounded border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-ink">
          {avertissementRoles}
        </p>
      )}

      {resource.ordre && rows.length > 0 ? (
        <div className="mt-8">
          <ListeOrdonnable
            ressource={resourceKey}
            forme="table"
            entetes={[...resource.listColumns.map((c) => c.label), ""]}
            lignes={rows.map((row) => {
              const id = (row as { id: number }).id;
              const premier = row[resource.listColumns[0]?.name ?? ""];
              return {
                id,
                libelle: premier == null || premier === "" ? `n° ${id}` : String(premier),
                contenu: (
                  <>
                    {resource.listColumns.map((c) => (
                      <td key={c.name} className="px-5 py-3 text-ink/80">
                        {cellule(c.name, row[c.name])}
                      </td>
                    ))}
                    <td className="px-5 py-3">{actions(id)}</td>
                  </>
                ),
              };
            })}
          />
        </div>
      ) : (
      <div className="qp-card mt-8 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-or/20 text-greypearl">
              {resource.listColumns.map((c) => (
                <th key={c.name} className="px-5 py-3 font-medium uppercase tracking-wider">
                  {c.label}
                </th>
              ))}
              <th className="px-5 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={resource.listColumns.length + 1}
                  className="px-5 py-10 text-center font-serif text-greypearl"
                >
                  Aucun élément pour l&apos;instant.
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const id = (row as { id: number }).id;
                return (
                  <tr key={id} className="border-b border-or/10 hover:bg-rose/20">
                    {resource.listColumns.map((c) => (
                      <td key={c.name} className="px-5 py-3 text-ink/80">
                        {cellule(c.name, row[c.name])}
                      </td>
                    ))}
                    <td className="px-5 py-3">{actions(id)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
}
