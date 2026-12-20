import "server-only";
import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

export function settings() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !publishable || !secret)
    throw new Error("Missing Supabase configuration");
  return { url, publishable, secret };
}
// There is no browser Supabase client. Server routes own the session.
export const cookieName = "pp-auth";
export function sessionClient(cookies: CookieMethodsServer) {
  const { url, publishable } = settings();
  return createServerClient(url, publishable, {
    cookieOptions: {
      name: cookieName,
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
    cookies,
  });
}
// Never attach a user session to the privileged client.
export function backend() {
  const { url, secret } = settings();
  return createClient(url, secret, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    },
  });
}
