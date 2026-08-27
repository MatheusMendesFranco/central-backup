import Link from "next/link";
import ResetPasswordForm from "./reset-password-form";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token || "";
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <span className="eyebrow">NOVO ACESSO</span>
        <h1>Redefinir senha</h1>
        <p>Crie uma senha exclusiva para o Central CRM. O link deixará de funcionar após a alteração.</p>
        {token ? <ResetPasswordForm token={token} /> : <p className="form-error">Este link de recuperação está incompleto.</p>}
        <small><Link href="/login">Voltar para o login</Link></small>
      </section>
    </main>
  );
}
