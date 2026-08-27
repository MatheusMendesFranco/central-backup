# Matriz de rastreabilidade da implementação

**Commit-base:** `4337c147d8a00ada0030a4ef7e1989dd1df01657`

**Branch de implementação:** `feat/saas-vps-hardening`

**Baseline original:** lint, typecheck e build aprovados; 4/8 testes aprovados; 5 vulnerabilidades altas em dependências de produção.
**Gate desta entrega:** lint, TypeScript e build aprovados; 16/16 testes aprovados no Node 22.23.2; audit de produção sem vulnerabilidades; migration/backup/restore aprovados em ambiente descartável.

Os status são atualizados a cada fase. “Corrigido” significa que há código e teste no repositório; controles que exigem serviço, credencial, ambiente real ou decisão arquitetural permanecem explicitamente pendentes.

| ID do diagnóstico | Problema | Evidência atual | Solução proposta | Arquivos afetados | Testes | Status |
|---|---|---|---|---|---|---|
| SEC-01 | Primeiro usuário vira superadministrador | `db/permissions.ts` executa bootstrap dentro de toda autorização | Remover bootstrap implícito e criar setup explícito, allowlisted, com token de uso único e trava persistente | `db/permissions.ts`, nova rota de setup, schema/migration, runtime | Anônimo, email fora da allowlist, token inválido, repetição e concorrência | corrigido |
| SEC-02 | Leitura excessiva do workspace | `workspace:read` libera o agregado inteiro | Matriz deny-by-default, consultas e serialização condicionais, capabilities no frontend | permissions, workspace API, frontend | Papel × módulo × tenant | corrigido |
| SEC-03 | MIME de upload confiado e servido inline | `file.type` é persistido e devolvido como `Content-Type` | Magic bytes, mapeamento extensão/MIME, download attachment e `nosniff` | documentos, utilitário de upload | HTML disfarçado, assinatura divergente, tamanho e tenant | corrigido |
| SEC-04 | Dependências vulneráveis | `npm audit --omit=dev`: 5 altas | Atualizar Next/transitivas e substituir SheetJS vulnerável | package/lock, importadores de planilha | audit, parsing e build | corrigido |
| SEC-05 | SSRF na Evolution | URL custom aceita DNS/redirect sem allowlist | Allowlist explícita, bloqueio de credencial/IP/porta, redirect manualmente proibido e timeout | WhatsApp, runtime/env | Hosts/IPs/redirects proibidos | corrigido |
| SEC-06 | Headers/CSRF/rate limit insuficientes | Sem política central no Worker | Headers globais, validação same-origin e rate limit persistente para ações críticas | Worker, camada HTTP, schema/migration | Headers, Origin e limite | corrigido |
| DATA-01 | D1 sem integridade suficiente | Ausência de FKs e índices compostos | Migration progressiva com índices/invariantes seguras; estratégia PostgreSQL documentada | schema/migrations | Banco descartável e isolamento | parcialmente corrigido |
| DATA-02 | Operações multi-etapa parciais | Documentos, WhatsApp, importação e pipeline sem unidade de trabalho | Batch/transação local, outbox/idempotência e compensação onde houver serviço externo | APIs e schema | Falha injetada e retry | parcialmente corrigido |
| DATA-03 | Supabase incompleto | Migration não cobre todos os módulos D1 | Completar catálogo e migration aditiva sem cutover | `supabase/migrations`, documentação | SQL/RLS em banco descartável | confirmado |
| PERF-01 | Polling e payload integrais | Workspace inteiro a cada 12 s | Paginação/projeções e pausa de polling; migração por domínio | workspace/frontend | Contrato e carga | confirmado |
| QA-01 | 4/8 testes falham e sem CI | Baseline desta branch | Trocar testes de regex obsoletos, cobrir políticas e criar pipeline | `tests`, `.github/workflows` | Suite e gates | corrigido |
| AUTH-01 | Sem login/senha próprio para VPS | Identidade delegada ao Sites | Preservar SIWC e adicionar autenticação própria no perfil VPS | auth, frontend, infra, docs | Setup único, login, logout, sessão, convite e isolamento entre tenants | corrigido |
| API-01 | Validação ad hoc | Payloads genéricos nas rotas | Schemas/limites compartilhados e problemas padronizados | camada HTTP e APIs | Payloads inválidos/grandes | confirmado |
| API-02 | Erros internos expostos | Documentos/WhatsApp retornam `error.message` | Erro público estável + request/incident ID; detalhes apenas em log redigido | APIs, observabilidade | Falha de storage/provedor | corrigido |
| WA-01 | WhatsApp síncrono sem idempotência | Envio precede persistência confiável | Idempotency key, outbox e webhook/status preparados | WhatsApp e schema | Retry/duplicidade/falha | confirmado |
| PERF-02 | Importação sequencial/N+1 | Loop de até 2.000 linhas | Limites, staging/job e processamento em lote | workspace/importação | Lote e retomada | confirmado |
| DB-01 | Índices esparsos | Consultas centrais sem compostos | Índices orientados às consultas atuais | schema/migration | Planos e migration limpa | corrigido |
| GOV-01 | Retenção/offboarding ausentes | Sem jobs/política técnica | Documentar e preparar estados/jobs; execução depende de infraestrutura | schema, jobs, docs | Export/delete/retention | parcialmente corrigido |
| OPS-01 | Sem observabilidade/restore comprovado | Ausência de health, SLO e runbooks | Health/readiness, logs estruturados, Docker/CI e runbooks de backup/restore/rollback | APIs, worker, infra, docs | Health HTTP e ciclo migration/backup/restore em ambiente descartável | parcialmente corrigido |
| AI-01 | IA sem governança por tenant | Conteúdo e uso persistidos | Feature setting, RBAC equivalente e retenção documentada | IA/settings/docs | Permissão e opt-out | parcialmente corrigido |
| UX-01 | Acessibilidade parcial | Elementos não semânticos/modais frágeis | Correções focadas nos fluxos alterados e checklist | componentes/CSS | Teclado e lint | confirmado |
| FLEX-01 | Regras/locale hardcoded | BRL, pt-BR e timezone fixos | Configurações por tenant e pipeline canônico | settings/frontend/schema | Tenant com locale distinto | confirmado |
| OPS-02 | Audit npm desligado no install | `.npmrc` | Job explícito de SCA no CI com política documentada | CI e segurança | Audit de produção | corrigido |
