"use client";

import { useState } from "react";
import Link from "next/link";

export default function InviteAcceptance({ token, passwordAuth }: { token: string; passwordAuth: boolean }) {
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">(token ? "idle" : "error");
  const [message, setMessage] = useState(token ? "Revise e aceite o acesso à empresa." : "O link do convite está incompleto.");

  async function accept(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("saving");
    const values = new FormData(event.currentTarget);
    const response = await fetch("/api/invitations/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, displayName: values.get("displayName"), password: values.get("password") }),
    });
    const result = await response.json().catch(() => ({})) as { error?: string; organizationId?: string };
    if (!response.ok || !result.organizationId) {
      setMessage(result.error || "Não foi possível aceitar o convite.");
      setState("error");
      return;
    }
    window.localStorage.setItem("central:organizationId", result.organizationId);
    setMessage("Convite aceito. Seu acesso está ativo.");
    setState("done");
  }

  return (
    <main className="invite-page">
      <section className="panel invite-card">
        <span className="eyebrow">ACESSO SEGURO</span>
        <h1>Convite para o Central CRM</h1>
        <p>{message}</p>
        {state === "done"
          ? <Link className="primary-button" href={passwordAuth ? "/login" : "/"}>{passwordAuth ? "Ir para o login" : "Abrir o CRM"}</Link>
          : <form className="auth-form" onSubmit={accept}>
              {passwordAuth && <><label>Nome completo<input name="displayName" minLength={2} maxLength={120} required /></label><label>Crie sua senha<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label></>}
              <button className="primary-button" type="submit" disabled={!token || state === "saving"}>{state === "saving" ? "Ativando…" : "Aceitar convite"}</button>
              {passwordAuth && <small>Já possui conta? <Link href="/login">Entre primeiro</Link> e reabra este convite.</small>}
            </form>}
      </section>
    </main>
  );
}
