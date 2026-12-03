import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/permissions";
import { getFormMeta } from "@/lib/forms/registry";
import { formsTableReady, loadForm } from "@/lib/forms/store";
import { formatDate } from "@/lib/format";
import { FormBuilder } from "@/components/admin/forms/FormBuilder";

export const dynamic = "force-dynamic";

export default async function FormEditorPage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  const meta = getFormMeta(key);
  if (!meta) notFound();
  await requirePermission(meta.permission);

  const [{ definition, source, updatedAt }, tableReady] = await Promise.all([
    loadForm(meta.key),
    formsTableReady(),
  ]);

  return (
    <div>
      <Link href="/admin/formulaires" className="text-xs text-or-deep underline">
        ← Tous les formulaires
      </Link>
      <p className="qp-overline mb-1 mt-4">{meta.group}</p>
      <h1 className="qp-title text-4xl text-ink">{meta.label}</h1>
      <p className="mt-2 max-w-2xl text-sm text-greypearl">
        Modifiez les sections et les questions du formulaire. L&apos;enregistrement le met en
        ligne tout de suite ; les candidatures déjà reçues ne changent pas et restent lisibles.
      </p>

      <div className="mt-8">
        <FormBuilder
          formKey={meta.key}
          publicPath={meta.publicPath}
          initial={definition}
          original={meta.defaults}
          initialSource={source}
          initialUpdatedLabel={formatDate(updatedAt) || null}
          lockedIds={[...meta.lockedQuestionIds]}
          tableReady={tableReady}
        />
      </div>
    </div>
  );
}
