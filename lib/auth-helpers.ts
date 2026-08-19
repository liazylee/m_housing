import "server-only";

import { auth } from "@/auth";
import { userExists } from "./repositories/UserRepository";

// Defense-in-depth behind proxy.ts for routes that scope data by user. The
// userExists check kills long-lived JWTs of deleted accounts.
export async function currentUserId(): Promise<string | null> {
  const session = await auth();
  const id = session?.user?.id ?? null;
  return id && userExists(id) ? id : null;
}

export type CurrentUser = { id: string; role: "owner" | "member" };

// Same as currentUserId plus the role, for shared-data routes that stamp
// provenance on writes and restrict deletes to the owner.
export async function currentUser(): Promise<CurrentUser | null> {
  const session = await auth();
  const id = session?.user?.id ?? null;
  if (!id || !userExists(id)) return null;
  return { id, role: session?.user?.role === "owner" ? "owner" : "member" };
}
