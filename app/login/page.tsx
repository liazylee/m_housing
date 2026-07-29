"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useLang } from "@/components/useLang";

export default function LoginPage() {
  const { t, toggle } = useLang();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const result = await signIn("credentials", { email, password, redirect: false });
    if (result?.error) {
      setError(t.auth.errorInvalidCredentials);
      setBusy(false);
      return;
    }
    const raw = new URLSearchParams(window.location.search).get("callbackUrl") ?? "/";
    // Same-origin paths only; anything else falls back to the workbench.
    window.location.assign(raw.startsWith("/") && !raw.startsWith("//") ? raw : "/");
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-4 p-4">
      <div className="panel grid gap-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-moss">{t.header.brand}</p>
            <h1 className="bg-gradient-to-r from-ink to-moss bg-clip-text text-xl font-bold text-transparent">{t.auth.loginTitle}</h1>
          </div>
          <button className="btn" onClick={toggle}>{t.langName}</button>
        </div>
        <form className="grid gap-3" onSubmit={submit}>
          <label className="field">
            <span className="label">{t.auth.email}</span>
            <input className="input" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label className="field">
            <span className="label">{t.auth.password}</span>
            <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {error && <p className="rounded-md bg-clay/15 p-2 text-sm text-clay">{error}</p>}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? t.auth.signingIn : t.auth.signIn}
          </button>
        </form>
        <p className="text-sm text-ink/70">
          {t.auth.needAccount}{" "}
          <a className="font-semibold text-moss underline" href="/register">{t.auth.signUp}</a>
        </p>
      </div>
    </main>
  );
}
