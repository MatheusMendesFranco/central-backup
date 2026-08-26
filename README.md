# Central CRM

CRM SaaS multiempresa para leads, funil, vendas, WhatsApp, agenda, documentos,
IA e administração de workspaces. O projeto preserva a execução em ChatGPT
Sites/Cloudflare e inclui um perfil autocontido para VPS com Docker.

## Estado desta versão

Esta branch conclui o hardening P0 do diagnóstico técnico e prepara um **beta
privado controlado**. Ela não autoriza disponibilidade geral sem ensaio de
restore, teste de carga, monitoramento externo e validação independente de
segurança.

Principais controles:

- bootstrap do proprietário explícito, allowlisted, atômico e de uso único;
- login por senha na VPS, PBKDF2-SHA256, cookies `HttpOnly`/`SameSite`/`Secure`,
  sessões revogáveis e convites com token armazenado somente como hash;
- seleção de tenant centralizada e RBAC deny-by-default por módulo;
- respostas do workspace projetadas conforme as capabilities do usuário;
- upload validado por assinatura, limite de 15 MB, download como attachment e
  armazenamento privado;
- allowlist HTTPS para Evolution API, sem redirects, IP literal, credencial na
  URL ou porta arbitrária;
- CSRF same-origin, limites de payload, rate limit persistente e headers globais;
- migrations versionadas, health/readiness, logs JSON e request ID;
- CI com lint, TypeScript, testes, build, audit de produção e imagem Docker.

## Execução local para desenvolvimento

Requisitos: Node.js `>=22.23.2 <23`, Linux, `flock`, `curl` e GNU `timeout`.

```bash
npm ci
npm run dev
```

O desenvolvimento padrão usa os bindings locais definidos pelo Vinext/Vite.

## Validação

```bash
npm run lint
npm run typecheck
npm test
npm audit --omit=dev --audit-level=high
```

O comando `npm test` faz o build antes da suíte. Os testes unitários isolados
podem ser executados com `npm run test:unit` depois de existir um `dist/` atual.

## Hospedagem

- ChatGPT Sites/Cloudflare: D1 (`DB`), R2 (`BUCKET`) e autenticação SIWC.
- VPS single-node: SQLite WAL, armazenamento em volume local e autenticação por
  senha; veja [DEPLOY_VPS.md](DEPLOY_VPS.md).
- Escala multi-node/HA: PostgreSQL com RLS e storage S3-compatible; a decisão e
  os limites estão em [ARCHITECTURE.md](ARCHITECTURE.md).

## Variáveis sensíveis

Nunca versione os valores reais. Use `.env.example` para Sites e
`.env.production.example` para VPS.

- `CENTRAL_SECRETS_MASTER_KEY`: chave aleatória independente, mínimo 32 caracteres;
- `CENTRAL_BOOTSTRAP_ADMIN_EMAILS`: allowlist do primeiro proprietário;
- `CENTRAL_BOOTSTRAP_TOKEN`: token de setup com mínimo 32 caracteres;
- `CENTRAL_EVOLUTION_ALLOWED_HOSTS`: hosts Evolution separados por vírgula;
- `OPENAI_API_KEY` e `OPENAI_MODEL`: integração opcional de IA.

Após concluir `/setup`, remova o token e a allowlist de bootstrap do ambiente.

## Documentação

- [Arquitetura](ARCHITECTURE.md)
- [Deploy na VPS](DEPLOY_VPS.md)
- [Segurança](SECURITY.md)
- [Relatório da implementação](IMPLEMENTATION_REPORT.md)
- [Diagnóstico original](RELATORIO_DIAGNOSTICO_CRM.md)
- [Plano Supabase/PostgreSQL](docs/SUPABASE_VPS.md)
