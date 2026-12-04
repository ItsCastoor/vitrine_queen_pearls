import { redirect } from "next/navigation";

/**
 * Ancienne adresse du planning, conservée en redirection.
 *
 * L'écran a fusionné avec les créneaux récurrents sous /admin/emploi-du-temps.
 * Cette page reste parce que des liens traînent forcément : un signet, un
 * message, la barre d'adresse d'une habitude. Une redirection coûte un fichier
 * de dix lignes ; un 404 coûte un « ça ne marche plus » auquel il faut répondre.
 *
 * Les paramètres sont reportés : une semaine ou une séance partagée par lien
 * continue de s'ouvrir au bon endroit.
 */
export default async function AnciennePageplanning({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;

  const q = new URLSearchParams();
  for (const [cle, valeur] of Object.entries(params)) {
    if (typeof valeur === "string") q.set(cle, valeur);
  }

  const suite = q.toString();
  redirect(`/admin/emploi-du-temps${suite ? `?${suite}` : ""}`);
}
