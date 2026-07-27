import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: "owner" | "member";
    } & DefaultSession["user"];
  }

  interface User {
    role?: "owner" | "member";
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    role?: "owner" | "member";
  }
}

// next-auth v5 sources its callback JWT type from @auth/core, so the same
// fields must be declared there for the auth.config.ts callbacks to typecheck.
declare module "@auth/core/jwt" {
  interface JWT {
    uid?: string;
    role?: "owner" | "member";
  }
}
