import Link from "next/link";
import ForgotPasswordForm from "./forgot-password-form";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <span className="eyebrow">RECUPERAÇÃO SEGURA</span>
        <h1>Esqueci minha senha</h1>
        <p>Informe seu e-mail. Se houver uma conta ativa, enviaremos um link de uso único com validade de 30 minutos.</p>
        <ForgotPasswordForm />
        <small><Link href="/login">Voltar para o login</Link></small>
      </section>
    </main>
  );
}
