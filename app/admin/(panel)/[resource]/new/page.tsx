import Link from "next/link";
import { notFound } from "next/navigation";
import { getResource } from "@/lib/admin/registry";
import { resolveDynamicFields } from "@/lib/admin/queries";
import { saveResource } from "@/app/admin/actions";
import { ResourceForm } from "@/components/admin/ResourceForm";
import { requirePermission } from "@/lib/auth/permissions";
import type { ModuleKey } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export default async function NewResourcePage({
  params,
}: {
  params: Promise<{ resource: string }>;
}) {
  const { resource: resourceKey } = await params;
  const resource = getResource(resourceKey);
  if (!resource || resource.canCreate === false) notFound();

  await requirePermission(resourceKey as ModuleKey);

  const action = saveResource.bind(null, resourceKey, null);
  const fields = await resolveDynamicFields(resource.fields);
  // Les champs qui ont une valeur de départ (cases à cocher d'office) : « Nouveau » ne démarre pas vide.
  const valeursInitiales = Object.fromEntries(
    resource.fields.filter((f) => f.defaut !== undefined).map((f) => [f.name, f.defaut]),
  );

  return (
    <div>
      <Link href={`/admin/${resourceKey}`} className="qp-navlink">
        ← {resource.label}
      </Link>
      <h1 className="qp-title mt-3 text-4xl text-ink">
        Nouveau · {resource.labelSingular}
      </h1>

      <div className="mt-8">
        <ResourceForm action={action} fields={fields} values={valeursInitiales} />
      </div>
    </div>
  );
}
