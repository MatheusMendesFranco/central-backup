# Relatório da implementação SaaS/VPS

**Commit-base:** `4337c147d8a00ada0030a4ef7e1989dd1df01657`

**Branch:** `feat/saas-vps-hardening`
**Referência:** `RELATORIO_DIAGNOSTICO_CRM.md`

## Entregue

| Frente | Resultado |
| --- | --- |
| Bootstrap | Removida promoção automática; setup único com allowlist, token e trava persistente |
| Autorização | Policy central, capabilities, seleção de tenant e resposta por módulo/campo |
| Identidade VPS | Login/senha, sessão, logout, setup, convites e expiração |
| Documentos | Magic bytes, limites, storage privado, attachment, `nosniff` e compensação |
| Integrações | SSRF/redirect/timeout, erros redigidos e incident ID |
| Plataforma HTTP | CSRF, limites, rate limit, headers, request ID, health/readiness e logs JSON |
| Dependências | SheetJS removido; parser limitado; audit de produção sem alta/crítica no último gate local |
| Banco | Índices, uniques, migrations de setup/auth/rate limit e executor com checksum |
| VPS | Runtime Node + SQLite/filesystem, Docker multi-stage não-root, Compose e Caddy TLS |
| Operação | Backup/restore com manifesto, rollback e checklist pós-deploy |
| Qualidade | Testes comportamentais, runtime/migrations, CI e build da imagem |

## Decisão arquitetural

O perfil VPS usa SQLite WAL e volume local somente para uma réplica. Ele é uma
ponte operacional reversível, não o banco final de um SaaS horizontal. O alvo
aprovado para múltiplas réplicas é PostgreSQL/Supabase com RLS e storage
S3-compatible, após completar o schema, dry-run, reconciliação e rollback.

## Itens ainda abertos

- MFA e recuperação de senha;
- outbox, retry e webhook idempotente para WhatsApp;
- importação assíncrona com progresso/retomada;
- APIs paginadas substituindo o payload agregado;
- catálogo/RLS Supabase completo e cutover ensaiado;
- retenção/LGPD, observabilidade externa, carga, pentest e restore periódico comprovado na VPS.

## Classificação após esta entrega

O sistema sai de protótipo inseguro para candidato a **beta privado controlado**.
Não deve ser vendido como disponibilidade geral até os itens operacionais e de
escala acima passarem por evidência no ambiente real.

## Validação final

| Gate | Resultado |
| --- | --- |
| Runtime | Node.js 22.23.2 fixado no projeto, CI e imagem |
| Lint | aprovado |
| TypeScript | aprovado |
| Build | aprovado e artefato Sites validado |
| Testes | 16/16 aprovados, incluindo o fluxo HTTP VPS e isolamento cross-tenant |
| Dependências de produção | 0 vulnerabilidades no `npm audit --omit=dev` |
| Dependências completas | 4 moderadas transitivas em `drizzle-kit`; a correção automática exige downgrade incompatível |
| Dados operacionais | migration, backup, manifesto, validação e restore aprovados em diretório descartável |
| Compose | sintaxe YAML aprovada; build real da imagem delegado ao gate do PR porque Docker não existe neste executor |

## Restrições respeitadas

Nenhum deploy, alteração de DNS, migration em produção, uso de credenciais
reais, envio de WhatsApp, exclusão de dados reais ou merge automático foi
executado. A entrega permanece revisável por pull request.
