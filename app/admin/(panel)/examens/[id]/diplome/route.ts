import { hasPermission } from "@/lib/auth/permissions";
import { dessinerDiplome } from "@/lib/examens/diplome";
import { examenComplet } from "@/lib/examens/queries";

/**
 * Le diplôme d'un examen VALIDÉ, en PNG : l'aperçu de l'admin et son téléchargement
 * (`?telecharger=1`). Un route handler ne passe pas par la mise en page du panneau : la session et le
 * module « examens » se vérifient ici, comme pour une Server Action.
 *
 * `no-store` : le fichier porte le nom d'une membre, et un cache partagé ne doit pas le garder.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!(await hasPermission("examens"))) return new Response("Accès refusé.", { status: 403 });

  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return new Response("Examen introuvable.", { status: 404 });

  try {
    const e = await examenComplet(id);
    if (!e) return new Response("Examen introuvable.", { status: 404 });
    if (!e.validatedAt) return new Response("Seul un examen validé a un diplôme.", { status: 409 });

    const png = await dessinerDiplome({ niveau: e.level, nom: e.fiche.nom, dateExamen: e.examDate });
    const telecharger = new URL(request.url).searchParams.get("telecharger") === "1";
    return new Response(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, no-store",
        // Nom ASCII : jamais le nom d'une membre dans un en-tête.
        "Content-Disposition": `${telecharger ? "attachment" : "inline"}; filename="diplome-${e.level}-${e.id}.png"`,
      },
    });
  } catch (err) {
    console.error("[diplomes] aperçu impossible", err);
    return new Response("Le diplôme n'a pas pu être produit.", { status: 500 });
  }
}
