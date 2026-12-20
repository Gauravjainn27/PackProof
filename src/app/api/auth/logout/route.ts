import { client, allowWrite, json, fail, forget } from "@/lib/auth";
export async function POST(req: Request) {
  if (!allowWrite(req)) return fail("Invalid sign-out request.", 403);
  let confirmed = false;
  try {
    const { error } = await (
      await client(true)
    ).auth.signOut({ scope: "local" });
    confirmed = !error;
  } catch {
    /* Always clear the local session even if the provider is offline. */
  }
  await forget();
  return json({ ok: true, confirmed });
}
