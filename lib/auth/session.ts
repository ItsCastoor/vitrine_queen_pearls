import "server-only";
import { cache } from "react";
import { getIronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { admins } from "@/lib/db/schema";
import type { ModuleKey } from "./permissions";

export interface AdminSession {
  adminId?: number;
  username?: string;
  roleId?: number;
  /** Liste des moduleKey accessibles pour cet admin. */
  permissions?: ModuleKey[];
}

function sessionOptions(): SessionOptions {
  const password = process.env.SESSION_SECRET;
  if (!password || password.length < 32) {
    throw new Error(
      "SESSION_SECRET manquant ou trop court (32 caractères minimum). Voir .env.example.",
    );
  }
  return {
    password,
    cookieName: "qp_admin_session",
    // Sept jours, donnés au SCEAU (`ttl`) et non au seul cookie : iron-session
    // scelle sinon pour 14 jours, et une valeur de cookie recopiée restait valable
    // deux fois plus longtemps qu'annoncé. Sans `maxAge`, il en déduit celui du
    // cookie (ttl − 60 s). Même règle que la session membre (lib/membre/cle.ts).
    ttl: 60 * 60 * 24 * 7,
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    },
  };
}

/** Le cookie tel quel, SANS vérifier le compte : pour la connexion et la déconnexion. Ailleurs, `sessionAdmin`. */
export async function getSession(): Promise<AdminSession> {
  const cookieStore = await cookies();
  return getIronSession<AdminSession>(cookieStore, sessionOptions());
}

export async function createSession(
  adminId: number,
  username: string,
  roleId: number | null,
  permissions: ModuleKey[],
): Promise<void> {
  const cookieStore = await cookies();
  const session = await getIronSession<AdminSession>(cookieStore, sessionOptions());
  session.adminId = adminId;
  session.username = username;
  session.roleId = roleId ?? undefined;
  session.permissions = permissions;
  await session.save();
}

export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  const session = await getIronSession<AdminSession>(cookieStore, sessionOptions());
  session.destroy();
}

/**
 * Le compte existe-t-il encore, et n'est-il pas désactivé ? Relu en base, une fois
 * par rendu.
 *
 * Le cookie seul ne suffisait pas : un compte SUPPRIMÉ ou désactivé (une admin qui
 * a quitté le club) gardait l'accès jusqu'à l'expiration de son cookie. `isEnabled`
 * NULL (colonne pas encore migrée) vaut autorisé, comme à la connexion.
 */
const compteEnService = cache(async (adminId: number): Promise<boolean> => {
  const [a] = await db
    .select({ isEnabled: admins.isEnabled })
    .from(admins)
    .where(eq(admins.id, adminId))
    .limit(1);
  return !!a && a.isEnabled !== false;
});

/** La session d'un admin dont le compte est TOUJOURS en service, sinon `null`. */
export async function sessionAdmin(): Promise<AdminSession | null> {
  const session = await getSession();
  if (typeof session.adminId !== "number") return null;
  return (await compteEnService(session.adminId)) ? session : null;
}

export async function isAuthenticated(): Promise<boolean> {
  return (await sessionAdmin()) !== null;
}

/** Redirige vers /admin/login si non authentifié ou compte retiré. À utiliser dans les pages/actions admin. */
export async function requireAdmin(): Promise<AdminSession> {
  const session = await sessionAdmin();
  if (!session) redirect("/admin/login");
  return session;
}
