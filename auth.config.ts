import type { NextAuthConfig } from "next-auth";

// DB-free Auth.js config shared with proxy.ts. lib/db.ts (native better-sqlite3)
// must never enter this import graph: the proxy bundle has to stay pure JS.
export const authConfig = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  trustHost: true,
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      if (user?.id) {
        token.uid = user.id;
        token.role = user.role ?? "member";
      }
      return token;
    },
    session({ session, token }) {
      if (token.uid) {
        session.user.id = token.uid;
        session.user.role = token.role ?? "member";
      }
      return session;
    }
  }
} satisfies NextAuthConfig;
