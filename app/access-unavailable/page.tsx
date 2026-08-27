import Link from "next/link";
import { requireChatGPTUser } from "../chatgpt-auth";

export const dynamic = "force-dynamic";

export default async function AccessUnavailablePage() {
  await requireChatGPTUser("/access-unavailable");
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <span className="eyebrow">ACESSO INDISPONÍVEL</span>
        <h1>Sua conta não possui uma empresa ativa</h1>
        <p>O usuário pode estar aguardando um convite, suspenso ou vinculado a uma empresa temporariamente indisponível. Procure o administrador responsável.</p>
        <form action="/api/auth/logout" method="post"><button className="secondary-button" type="submit">Sair desta conta</button></form>
        <small><Link href="/login">Voltar ao login</Link></small>
      </section>
    </main>
  );
}
