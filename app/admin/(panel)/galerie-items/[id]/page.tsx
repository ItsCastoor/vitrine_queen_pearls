import Link from "next/link";
import { notFound } from "next/navigation";
import { getResource } from "@/lib/admin/registry";
import { getRow, resolveDynamicFields } from "@/lib/admin/queries";
import { saveResource } from "@/app/admin/actions";
import { ResourceForm } from "@/components/admin/ResourceForm";
import {
  getGalleryCategories,
  getCategoryOptions,
} from "@/lib/admin/gallery-helpers";
import { requirePermission } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export default async function EditGalleryItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("galerie-items");
  const { id } = await params;
  const resource = getResource("galerie-items");
  if (!resource) notFound();

  const row = await getRow("galerie-items", Number(id));
  if (!row) notFound();

  const categories = await getGalleryCategories();
  const action = saveResource.bind(null, "galerie-items", id);

  const resolved = await resolveDynamicFields(resource.fields);
  const fields = resolved.map((f) => {
    if (f.name === "categoryId") {
      return {
        ...f,
        label: "Catégorie",
        type: "select" as const,
        required: false,
        options: getCategoryOptions(categories),
      };
    }
    return f;
  });

  return (
    <div>
      <Link href="/admin/galerie-items" className="qp-navlink">
        ← {resource.label}
      </Link>
      <h1 className="qp-title mt-3 text-4xl text-ink">
        Modifier · {resource.labelSingular}
      </h1>

      <div className="mt-8">
        <ResourceForm
          action={action}
          fields={fields}
          values={{
            ...row,
            categoryId: row.categoryId ? String(row.categoryId) : "",
            partnerId: row.partnerId != null ? String(row.partnerId) : "",
          }}
        />
      </div>
    </div>
  );
}
