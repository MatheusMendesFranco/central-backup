"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";

export default function ResetPasswordForm({ token }: { token: string }) {
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (values.get("password") !== values.get("confirmation")) {
      setMessage("A confirmação da senha não confere.");
      setState("error");
      return;
    }
    setState("saving");
    const response = await fetch("/api/auth/reset-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password: values.get("password") }) });
    const result = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) {
      setMessage(result.error || "Não foi possível redefinir a senha.");
      setState("error");
      return;
    }
    setState("done");
  }

  if (state === "done") return <div className="auth-success"><strong>Senha atualizada.</strong><span>As sessões anteriores foram encerradas.</span><Link className="primary-button" href="/login">Entrar no CRM</Link></div>;
  return (
    <form className="auth-form" onSubmit={submit}>
      <label htmlFor="reset-password">Nova senha</label>
      <input id="reset-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required autoFocus />
      <label htmlFor="reset-confirmation">Confirme a nova senha</label>
      <input id="reset-confirmation" name="confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
      {message && <p className="form-error" role="alert">{message}</p>}
      <button className="primary-button" disabled={state === "saving"} type="submit">{state === "saving" ? "Salvando…" : "Redefinir senha"}</button>
    </form>
  );
}
