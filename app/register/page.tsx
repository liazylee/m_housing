"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useLang } from "@/components/useLang";

export default function RegisterPage() {
  const { t, toggle } = useLang();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const response = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password, inviteCode })
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      const byCode: Record<string, string> = {
        invite: t.auth.errorInviteCode,
        email_taken: t.auth.errorEmailTaken,
        invalid_email: t.auth.errorInvalidEmail,
        password_short: t.auth.errorPasswordShort
      };
      setError(byCode[data.error ?? ""] ?? t.auth.errorRegisterFailed);
      setBusy(false);
      return;
    }
    const result = await signIn("credentials", { email, password, redirect: false });
    window.location.assign(result?.error ? "/login" : "/");
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-4 p-4">
      <div className="panel grid gap-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-moss">{t.header.brand}</p>
            <h1 className="bg-gradient-to-r from-ink to-moss bg-clip-text text-xl font-bold text-transparent">{t.auth.registerTitle}</h1>
          </div>
          <button className="btn" onClick={toggle}>{t.langName}</button>
        </div>
        <form className="grid gap-3" onSubmit={submit}>
          <label className="field">
            <span className="label">{t.auth.name}</span>
            <input className="input" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="field">
            <span className="label">{t.auth.email}</span>
            <input className="input" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label className="field">
            <span className="label">{t.auth.password}</span>
            <input className="input" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <label className="field">
            <span className="label">{t.auth.inviteCode}</span>
            <input className="input" required value={inviteCode} onChange={(event) => setInviteCode(event.target.value)} />
          </label>
          {error && <p className="rounded-md bg-clay/15 p-2 text-sm text-clay">{error}</p>}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? t.auth.registering : t.auth.signUp}
          </button>
        </form>
        <p className="text-sm text-ink/70">
          {t.auth.haveAccount}{" "}
          <a className="font-semibold text-moss underline" href="/login">{t.auth.signIn}</a>
        </p>
      </div>
    </main>
  );
}
