import { NextResponse, type NextRequest } from "next/server";
import { sessionClient, cookieName } from "./lib/session";

// Refresh cookies on page requests. Authorization always happens again at the data boundary.
export async function proxy(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  if (req.cookies.getAll().some((c) => c.name.startsWith(cookieName))) {
    try {
      const auth = sessionClient({
        getAll: () => req.cookies.getAll(),
        setAll(values, headers) {
          for (const { name, value } of values) req.cookies.set(name, value);
          res = NextResponse.next({ request: req });
          for (const { name, value, options } of values)
            res.cookies.set(name, value, options);
          for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
        },
      });
      await auth.auth.getClaims();
    } catch {
      /* Pages handle missing configuration and service errors without disclosing secrets. */
    }
  }
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
export const config = { matcher: ["/artworks/:path*", "/products/:path*"] };
