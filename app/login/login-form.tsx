"use client";

import { Eye, EyeOff, LoaderCircle, LockKeyhole, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { FormEvent, useState } from "react";

export default function LoginForm({ returnTo, sessionExpired }: { returnTo: string; sessionExpired: boolean }) {
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  const [message, setMessage] = useState(sessionExpired ? "Sua sessão expirou. Entre novamente para continuar." : "");
  const [showPassword, setShowPassword] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("saving");
    setMessage("");
    const values = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: values.get("email"),
          password: values.get("password"),
          remember: values.get("remember") === "on",
          returnTo,
        }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; destination?: string };
      if (!response.ok) {
        setMessage(result.error || "Usuário ou senha inválidos.");
        setState("error");
        return;
      }
      window.location.assign(result.destination || returnTo);
    } catch {
      setMessage("Não foi possível conectar ao CRM. Verifique sua internet e tente novamente.");
      setState("error");
    }
  }

  return (
    <main className="nexus-auth-page">
      <section className="nexus-auth-hero" aria-label="Central CRM da Nexus">
        <div className="nexus-auth-brand"><span className="nexus-logo">N</span><strong>Nexus Soluções</strong></div>
        <div className="nexus-auth-copy">
          <span className="eyebrow">CENTRAL CRM</span>
          <h1>Relacionamentos que viram resultados.</h1>
          <p>Gestão comercial multiempresa com dados isolados, acesso por função e segurança em cada operação.</p>
        </div>
        <div className="nexus-trust"><ShieldCheck size={19} /><span>Ambiente protegido e auditável</span></div>
      </section>

      <section className="nexus-auth-panel">
        <div className="nexus-auth-card">
          <div className="auth-icon"><LockKeyhole size={24} /></div>
          <span className="eyebrow">ACESSO SEGURO</span>
          <h2>Entre na sua conta</h2>
          <p>Use as credenciais fornecidas pelo administrador da sua empresa.</p>
          <form className="auth-form" onSubmit={submit} noValidate>
            <label htmlFor="login-email">E-mail</label>
            <input id="login-email" name="email" type="email" autoComplete="username" inputMode="email" required autoFocus aria-describedby="login-feedback" />

            <div className="auth-label-row"><label htmlFor="login-password">Senha</label><Link href="/forgot-password">Esqueci minha senha</Link></div>
            <div className="password-field">
              <input id="login-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" maxLength={128} required aria-describedby="login-feedback" />
              <button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"} aria-pressed={showPassword}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            <label className="remember-row"><input name="remember" type="checkbox" /> <span>Lembrar de mim neste dispositivo</span></label>
            <div id="login-feedback" className={message ? "auth-feedback visible" : "auth-feedback"} role="alert" aria-live="polite">{message}</div>
            <button className="primary-button auth-submit" disabled={state === "saving"} type="submit">
              {state === "saving" ? <><LoaderCircle className="spin" size={18} />Entrando…</> : "Acessar o CRM"}
            </button>
          </form>
          <small>Novos acessos são criados somente por administradores autorizados.</small>
        </div>
      </section>
    </main>
  );
}
