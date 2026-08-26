"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";

export default function LoginForm({ returnTo }: { returnTo: string }) {
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("saving");
    setMessage("");
    const values = new FormData(event.currentTarget);
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: values.get("email"), password: values.get("password") }),
    });
    const result = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) {
      setMessage(result.error || "Não foi possível entrar.");
      setState("error");
      return;
    }
    window.location.assign(returnTo);
  }

  return (
    <main className="invite-page auth-page">
      <section className="panel invite-card auth-card">
        <div className="brand-mark">C</div>
        <span className="eyebrow">ACESSO AO WORKSPACE</span>
        <h1>Entre no Central CRM</h1>
        <p>Use o e-mail vinculado à sua empresa.</p>
        <form className="auth-form" onSubmit={submit}>
          <label>E-mail<input name="email" type="email" autoComplete="username" required autoFocus /></label>
          <label>Senha<input name="password" type="password" autoComplete="current-password" minLength={12} maxLength={128} required /></label>
          {message && <p className="form-error" role="alert">{message}</p>}
          <button className="primary-button" disabled={state === "saving"} type="submit">{state === "saving" ? "Entrando…" : "Entrar"}</button>
        </form>
        <small>Primeira instalação? <Link href="/setup">Configure a conta proprietária</Link>.</small>
      </section>
    </main>
  );
}
