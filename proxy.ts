import NextAuth from "next-auth";
import { authConfig } from "./auth.config";

const { auth } = NextAuth(authConfig);

// Route guard: everything except the auth endpoints, the login/register pages
// and the public PWA shell assets requires a session. API calls get a clean
// JSON 401 (never an HTML redirect); pages redirect to /login.
export const proxy = auth((request) => {
  if (request.auth?.user) return;
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const login = new URL("/login", request.nextUrl);
  const target = request.nextUrl.pathname + request.nextUrl.search;
  if (target !== "/") login.searchParams.set("callbackUrl", target);
  return Response.redirect(login);
});

export const config = {
  matcher: [
    "/((?!api/auth|api/register|login|register|_next/static|_next/image|manifest.json|sw.js|icon.svg|favicon.ico).*)"
  ]
};
