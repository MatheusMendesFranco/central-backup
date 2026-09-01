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

- bootstrap do administrador mestre por secrets, atômico e de uso único;
- login próprio no Sites e na VPS, bcrypt com custo 12, senha temporária com
  troca obrigatória e recuperação por token de uso único;
- cookies `HttpOnly`/`SameSite`/`Secure`, expiração absoluta e por inatividade,
  sessões revogáveis e invalidação por versão da senha;
- tenant ativo vinculado à sessão no servidor e RBAC deny-by-default por módulo;
- painel global Nexus separado do CRM das empresas, com suporte temporário
  autorizado pelo cliente, aviso visual e auditoria;
- respostas do workspace projetadas conforme as capabilities do usuário;
- upload validado por assinatura, limite de 15 MB, download como attachment e
  armazenamento privado;
- allowlist HTTPS para Evolution API, sem redirects, IP literal, credencial na
  URL ou porta arbitrária;
- CSRF same-origin, limites de payload, rate limit persistente e headers globais;
- migrations versionadas, health/readiness, logs JSON e request ID;
- CI com lint, TypeScript, testes, build, audit de produção e imagem Docker.

Evolução visual e de performance desta branch:

- identidade tecnológica com tokens de design e circuitos CSS sutis;
- nova central de comando orientada a próximas ações e capabilities;
- APIs específicas para shell, dashboard e busca global;
- métricas de pipeline no backend por `pipeline_stage_id` e `outcome`;
- remoção do polling integral de 12 segundos e carregamento sob demanda dos módulos legados;
- SBOM CycloneDX e secret scanning no CI.

O escopo e os itens ainda pendentes estão documentados em
[Fases 2 e 3 — identidade visual e central de comando](docs/PHASE_2_3_COMMAND_CENTER.md).

Integração seletiva do ZIP: novo módulo **Negociações** com múltiplos funis,
etapas configuráveis, valores por moeda, histórico transacional e APIs próprias.
Os logins e os dados do Pipeline atual permanecem preservados. Consulte
[escopo, validação e limites desta entrega](docs/ZIP_COMMERCIAL_INTEGRATION.md).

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

- ChatGPT Sites/Cloudflare: D1 (`DB`), R2 (`BUCKET`) e login próprio por senha;
  a privacidade do Site funciona como uma barreira externa adicional no beta.
- VPS single-node: SQLite WAL, armazenamento em volume local e autenticação por
  senha; veja [DEPLOY_VPS.md](DEPLOY_VPS.md).
- VPS com EasyPanel: perfil Compose sem Caddy, HTTPS pelo painel e os mesmos
  logins; veja [DEPLOY_EASYPANEL.md](DEPLOY_EASYPANEL.md).
- Escala multi-node/HA: PostgreSQL com RLS e storage S3-compatible; a decisão e
  os limites estão em [ARCHITECTURE.md](ARCHITECTURE.md).

## Variáveis sensíveis

Nunca versione os valores reais. Use `.env.example` para Sites e
`.env.production.example` para VPS com Caddy ou `.env.easypanel.example` para EasyPanel.

- `CENTRAL_SECRETS_MASTER_KEY`: chave aleatória independente, mínimo 32 caracteres;
- `NEXUS_MASTER_EMAIL` e `NEXUS_MASTER_NAME`: identidade inicial do mestre;
- `NEXUS_MASTER_INITIAL_PASSWORD`: senha temporária com pelo menos 24 caracteres;
- `NEXUS_MASTER_BOOTSTRAP_TOKEN`: token de bootstrap com mínimo 32 caracteres;
- `CENTRAL_PASSWORD_RESET_WEBHOOK_URL`: entrega opcional do link de recuperação;
- `CENTRAL_EVOLUTION_ALLOWED_HOSTS`: hosts Evolution separados por vírgula;
- `OPENAI_API_KEY` e `OPENAI_MODEL`: integração opcional de IA.

Após o primeiro acesso e a troca obrigatória, remova a senha e o token de
bootstrap do ambiente.

## Documentação

- [Arquitetura](ARCHITECTURE.md)
- [Deploy na VPS](DEPLOY_VPS.md)
- [Deploy no EasyPanel](DEPLOY_EASYPANEL.md)
- [Escopo e validação da preparação EasyPanel](docs/EASYPANEL_PREPARATION.md)
- [Segurança](SECURITY.md)
- [Autenticação e multiempresa](AUTHENTICATION.md)
- [Relatório da implementação](IMPLEMENTATION_REPORT.md)
- [Diagnóstico original](RELATORIO_DIAGNOSTICO_CRM.md)
- [Plano Supabase/PostgreSQL](docs/SUPABASE_VPS.md)
- [Automação WhatsApp com Evolution](docs/WHATSAPP_EVOLUTION_AUTOMATION.md)
