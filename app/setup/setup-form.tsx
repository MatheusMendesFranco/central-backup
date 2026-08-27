"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";

export default function SetupForm() {
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [message, setMessage] = useState("Use o e-mail autorizado e o token de instalação configurados no servidor.");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("saving");
    const values = new FormData(event.currentTarget);
    const response = await fetch("/api/setup/bootstrap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(values.entries())),
    });
    const result = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) {
      setMessage(result.error || "Não foi possível concluir a configuração.");
      setState("error");
      return;
    }
    setMessage("Conta proprietária criada. O token de instalação não pode ser reutilizado.");
    setState("done");
  }

  return (
    <main className="invite-page auth-page">
      <section className="panel invite-card auth-card">
        <span className="eyebrow">CONFIGURAÇÃO ÚNICA</span>
        <h1>Ative o Central CRM</h1>
        <p>{message}</p>
        {state === "done" ? <Link className="primary-button" href="/login">Ir para o login</Link> : (
          <form className="auth-form" onSubmit={submit}>
            <label>Nome completo<input name="displayName" minLength={2} maxLength={120} required autoFocus /></label>
            <label>E-mail autorizado<input name="email" type="email" autoComplete="username" required /></label>
            <label>Senha inicial<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
            <label>Token de instalação<input name="token" type="password" autoComplete="off" required /></label>
            {state === "error" && <p className="form-error" role="alert">{message}</p>}
            <button className="primary-button" disabled={state === "saving"} type="submit">{state === "saving" ? "Configurando…" : "Criar conta proprietária"}</button>
          </form>
        )}
      </section>
    </main>
  );
}
