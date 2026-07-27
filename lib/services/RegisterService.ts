import "server-only";

import { timingSafeEqual } from "node:crypto";
import { hash } from "bcryptjs";
import { claimLegacyData } from "../db";
import { ensureSeeded } from "../repositories/bootstrap";
import { createUser, findUserByEmail } from "../repositories/UserRepository";

export type RegisterResult =
  | { ok: true }
  | { ok: false; code: "invite" | "email_taken" | "invalid_email" | "password_short" };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function inviteCodeMatches(code: string): boolean {
  // Registration stays closed until AUTH_INVITE_CODE is configured.
  const expected = process.env.AUTH_INVITE_CODE ?? "";
  if (!expected || !code) return false;
  const given = Buffer.from(code);
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

export async function registerUser(input: {
  email?: unknown;
  password?: unknown;
  name?: unknown;
  inviteCode?: unknown;
}): Promise<RegisterResult> {
  ensureSeeded();
  const email = typeof input.email === "string" ? input.email.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const inviteCode = typeof input.inviteCode === "string" ? input.inviteCode : "";
  if (!inviteCodeMatches(inviteCode)) return { ok: false, code: "invite" };
  if (!EMAIL_PATTERN.test(email)) return { ok: false, code: "invalid_email" };
  if (password.length < 8) return { ok: false, code: "password_short" };
  if (findUserByEmail(email)) return { ok: false, code: "email_taken" };
  const passwordHash = await hash(password, 10);
  const user = createUser({ email, passwordHash, name });
  // The first account (owner) immediately claims all pre-auth data, so the
  // original single-user data is visible right after registration.
  if (user.role === "owner") claimLegacyData();
  return { ok: true };
}
