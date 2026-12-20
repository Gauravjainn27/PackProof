import { z } from "zod";
import { client, allowWrite, lookup, json, fail, forget } from "@/lib/auth";
const login = z.strictObject({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(512),
});
export async function POST(req: Request) {
  if (!allowWrite(req))
    return fail("Open the sign-in page in this browser.", 403);
  const input = login.safeParse(await req.json().catch(() => null));
  if (!input.success)
    return fail("Enter your email address and password.", 400);
  try {
    const auth = await client(true);
    const { data, error } = await auth.auth.signInWithPassword(input.data);
    if (error?.status === 429)
      return fail(
        "Too many attempts. Please wait before signing in again.",
        429,
      );
    if (error && (error.status === 0 || (error.status ?? 0) >= 500))
      throw error;
    if (error || !data.user)
      return fail("Check your email and password and try again.", 401);
    if (!(await lookup(data.user.id))) {
      await auth.auth.signOut({ scope: "local" });
      await forget();
      return fail("Ask your administrator to assign a PackProof role.", 403);
    }
    return json({ ok: true });
  } catch {
    await forget();
    return fail(
      "Sign-in is unavailable. Check the Supabase connection and try again.",
      503,
    );
  }
}
