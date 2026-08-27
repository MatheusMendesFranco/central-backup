"use client";

import { KeyRound, LoaderCircle, ShieldCheck } from "lucide-react";
import { FormEvent, useState } from "react";

export default function ChangePasswordForm({ temporary }: { temporary: boolean }) {
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("saving");
    setMessage("");
    const values = new FormData(event.currentTarget);
    if (values.get("newPassword") !== values.get("confirmation")) {
      setMessage("A confirmação da nova senha não confere.");
      setState("error");
      return;
    }
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: values.get("currentPassword"), newPassword: values.get("newPassword") }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; destination?: string };
      if (!response.ok) throw new Error(result.error || "Não foi possível alterar a senha.");
      window.location.assign(result.destination || "/");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível alterar a senha.");
      setState("error");
    }
  }

  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <div className="auth-icon"><KeyRound size={24} /></div>
        <span className="eyebrow">PROTEÇÃO DA CONTA</span>
        <h1>{temporary ? "Crie sua senha definitiva" : "Alterar senha"}</h1>
        <p>{temporary ? "A credencial recebida é temporária. Defina uma nova senha antes de acessar o CRM." : "A alteração encerrará todas as outras sessões abertas."}</p>
        <div className="auth-security-note"><ShieldCheck size={17} /><span>Mínimo de 12 caracteres, com maiúscula, minúscula, número e símbolo.</span></div>
        <form className="auth-form" onSubmit={submit}>
          <label htmlFor="current-password">Senha atual</label>
          <input id="current-password" name="currentPassword" type="password" autoComplete="current-password" maxLength={128} required autoFocus />
          <label htmlFor="new-password">Nova senha</label>
          <input id="new-password" name="newPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
          <label htmlFor="confirm-password">Confirme a nova senha</label>
          <input id="confirm-password" name="confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
          {message && <p className="form-error" role="alert">{message}</p>}
          <button className="primary-button" disabled={state === "saving"} type="submit">{state === "saving" ? <><LoaderCircle className="spin" size={18} />Salvando…</> : "Salvar nova senha"}</button>
        </form>
      </section>
    </main>
  );
}
