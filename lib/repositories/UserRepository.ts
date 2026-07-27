import "server-only";

import { randomUUID } from "node:crypto";
import { sqlite } from "../db";

// Persistence for login accounts. Passwords exist here only as bcrypt hashes.
// No business logic.

export interface AppUser {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  role: "owner" | "member";
  createdAt: string;
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: string;
  created_at: string;
}

function fromRow(row: UserRow): AppUser {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    name: row.name,
    role: row.role === "owner" ? "owner" : "member",
    createdAt: row.created_at
  };
}

export function findUserByEmail(email: string): AppUser | undefined {
  const row = sqlite.prepare("select * from users where email = ?").get(email.trim()) as UserRow | undefined;
  return row ? fromRow(row) : undefined;
}

export function userExists(id: string): boolean {
  return sqlite.prepare("select 1 from users where id = ?").get(id) !== undefined;
}

export function countUsers(): number {
  const row = sqlite.prepare("select count(*) as n from users").get() as { n: number };
  return row.n;
}

export function createUser(input: { email: string; passwordHash: string; name: string }): AppUser {
  // Atomic so the count-based owner promotion cannot interleave with a
  // concurrent registration.
  const insert = sqlite.transaction((): AppUser => {
    const user: AppUser = {
      id: randomUUID(),
      email: input.email.trim(),
      passwordHash: input.passwordHash,
      name: input.name.trim(),
      role: countUsers() === 0 ? "owner" : "member",
      createdAt: new Date().toISOString()
    };
    sqlite.prepare(`
      insert into users (id, email, password_hash, name, role, created_at)
      values (?, ?, ?, ?, ?, ?)
    `).run(user.id, user.email, user.passwordHash, user.name, user.role, user.createdAt);
    return user;
  });
  return insert();
}
