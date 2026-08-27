"use client";

import { FormEvent, useState } from "react";

export default function ForgotPasswordForm() {
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    const values = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/forgot-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: values.get("email") }) });
      const result = await response.json().catch(() => ({})) as { message?: string; error?: string };
      setMessage(result.message || result.error || "Se os dados estiverem corretos, você receberá as instruções.");
    } catch {
      setMessage("Não foi possível conectar. Tente novamente em instantes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <label htmlFor="recovery-email">E-mail</label>
      <input id="recovery-email" name="email" type="email" autoComplete="username" required autoFocus />
      {message && <p className="auth-security-note" role="status">{message}</p>}
      <button className="primary-button" type="submit" disabled={saving}>{saving ? "Solicitando…" : "Enviar instruções"}</button>
    </form>
  );
}
