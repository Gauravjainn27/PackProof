import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { profileSchema, trustedWrite, type Profile } from "./access";
import { sessionClient, backend, cookieName } from "./session";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", Pragma: "no-cache" },
  });
}
export const fail = (error: string, status: number) => json({ error }, status);
export const allowWrite = (req: Request) =>
  trustedWrite(
    req.headers.get("origin"),
    req.headers.get("host"),
    req.headers.get("content-type"),
  );
export async function client(write: boolean) {
  const jar = await cookies();
  return sessionClient({
    getAll: () => jar.getAll(),
    setAll(values) {
      // Page refresh writes are handled by proxy.ts. All API responses are no-store.
      if (write)
        for (const { name, value, options } of values)
          jar.set(name, value, options);
    },
  });
}
export async function forget() {
  const jar = await cookies();
  for (const c of jar.getAll())
    if (c.name === cookieName || c.name.startsWith(cookieName + "."))
      jar.delete(c.name);
}
export async function lookup(id: string) {
  const { data, error } = await backend()
    .from("profiles")
    .select("id,display_name,role")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Profile lookup unavailable");
  const parsed = profileSchema.safeParse(data);
  return parsed.success && parsed.data.id === id ? parsed.data : null;
}
type Access =
  | { ok: true; profile: Profile }
  | { ok: false; status: 401 | 403 | 503; error: string };
export async function identify(write = false): Promise<Access> {
  try {
    const { data, error } = await (await client(write)).auth.getUser();
    if (
      error &&
      (error.status === 429 ||
        (error.status ?? 0) >= 500 ||
        error.name === "AuthRetryableFetchError")
    )
      throw error;
    if (error || !data.user)
      return { ok: false, status: 401, error: "Sign in to continue." };
    const profile = await lookup(data.user.id);
    return profile
      ? { ok: true, profile }
      : {
          ok: false,
          status: 403,
          error: "Your account has no PackProof role.",
        };
  } catch {
    return {
      ok: false,
      status: 503,
      error:
        "Unable to verify access. Check the project configuration or try again.",
    };
  }
}
export async function requirePage() {
  const result = await identify();
  if (!result.ok)
    redirect(
      result.status === 401
        ? "/login"
        : result.status === 403
          ? "/login?reason=role"
          : "/login?reason=service",
    );
  return result.profile;
}
