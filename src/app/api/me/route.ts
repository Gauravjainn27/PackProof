import { identify, json, fail } from "@/lib/auth";
export async function GET() {
  const access = await identify(true);
  return access.ok ? json(access.profile) : fail(access.error, access.status);
}
