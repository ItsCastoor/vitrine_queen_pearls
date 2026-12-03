import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isAuthenticated } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import {
  GOOGLE_FINAL_PREFIX,
  isAllowedGoogleUrl,
  parseGoogleForm,
} from "@/lib/forms/google-import";
import { sectionSchema } from "@/lib/forms/types";

/**
 * POST /api/admin/forms/import-google — convertit un Google Forms public en
 * sections et questions pour le constructeur de formulaires.
 *
 * Le serveur va chercher la page lui-même (Google ne sert pas ses formulaires
 * aux appels d'autres sites) : c'est une requête sortante pilotée par une adresse
 * saisie par l'utilisateur, le schéma classique d'une SSRF. D'où :
 *  - une liste blanche stricte (`docs.google.com/forms/…`, raccourci `forms.gle/…`) ;
 *  - les redirections sont suivies À LA MAIN, chaque adresse étant revérifiée
 *    AVANT d'être appelée (un raccourci ne peut pas mener ailleurs) ;
 *  - un délai et une taille maximale.
 * Rien d'autre n'est jamais téléchargé par cette route.
 *
 * Ne modifie rien : le résultat repart au navigateur, qui l'ajoute au
 * constructeur. Enregistrer reste un geste séparé.
 */

const bodySchema = z.object({ url: z.string().trim().url("Adresse invalide.").max(500) });

const MAX_HOPS = 5;
const MAX_BYTES = 5 * 1024 * 1024;

type Fetched = { ok: true; html: string } | { ok: false; status: number; error: string };

async function fetchGoogleForm(startUrl: string): Promise<Fetched> {
  let url = startUrl;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (!isAllowedGoogleUrl(url)) {
      return { ok: false, status: 400, error: "Ce lien ne mène pas à un formulaire Google." };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
        headers: { "user-agent": "Mozilla/5.0 (compatible; FormImport)" },
      });
    } catch {
      return { ok: false, status: 502, error: "Formulaire injoignable." };
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) return { ok: false, status: 400, error: "Ce lien ne mène pas à un formulaire Google." };
      try {
        url = new URL(location, url).toString();
      } catch {
        return { ok: false, status: 400, error: "Ce lien ne mène pas à un formulaire Google." };
      }
      continue;
    }

    if (!res.ok) {
      return {
        ok: false,
        status: 400,
        error:
          "Google ne sert pas ce formulaire. Vérifiez qu'il est public (« Tous les utilisateurs disposant du lien »).",
      };
    }
    if (!url.startsWith(GOOGLE_FINAL_PREFIX)) {
      return { ok: false, status: 400, error: "Ce lien ne mène pas à un formulaire Google." };
    }

    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > MAX_BYTES) return { ok: false, status: 400, error: "Formulaire trop volumineux." };
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > MAX_BYTES) return { ok: false, status: 400, error: "Formulaire trop volumineux." };
    return { ok: true, html: new TextDecoder("utf-8").decode(buffer) };
  }
  return { ok: false, status: 400, error: "Trop de redirections." };
}

export async function POST(request: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }
  if (!(await hasPermission("recrutement")) && !(await hasPermission("partenaires"))) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Données invalides." },
      { status: 400 },
    );
  }

  const fetched = await fetchGoogleForm(parsed.data.url);
  if (!fetched.ok) {
    return NextResponse.json({ error: fetched.error }, { status: fetched.status });
  }

  try {
    const idTag = Math.random().toString(36).replace(/[^a-z0-9]/g, "").slice(2, 6) || "imp";
    const result = parseGoogleForm(fetched.html, idTag);
    // Ce que le site sait enregistrer, ni plus ni moins : mieux vaut le dire ici que laisser l'enregistrement échouer plus tard.
    const valid = z.array(sectionSchema).safeParse(result.sections);
    if (!valid.success) {
      return NextResponse.json(
        { error: "Le formulaire importé dépasse les limites du site." },
        { status: 400 },
      );
    }
    return NextResponse.json({ ...result, sections: valid.data });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Formulaire illisible." },
      { status: 400 },
    );
  }
}
