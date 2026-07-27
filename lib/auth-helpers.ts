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
