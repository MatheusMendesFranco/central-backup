# Fases 2 e 3 — identidade visual e central de comando

Data da validação: 2026-08-27  
Branch-base: `feat/auth-saas-nexus`  
Commit-base: `680052c778636490b7809e6b9e4152fff6e9d7c1`

## Estado anterior

- `main` permanecia em `4337c147d8a00ada0030a4ef7e1989dd1df01657`.
- As entregas de auditoria, hardening e autenticação estavam em pull requests abertos, ainda não integrados à `main`.
- A home carregava todo o `/api/workspace` e repetia a mesma carga a cada 12 segundos.
- Busca, indicadores e notificações eram calculados no navegador sobre todas as coleções.
- O dashboard determinava oportunidades abertas, ganhas e perdidas por nomes literais de status.
- A tela de login seguro já existia na branch de autenticação.

## Baseline antes da mudança

| Verificação | Resultado |
| --- | --- |
| `npm ci` | Aprovado; 528 pacotes instalados |
| `npm run lint` | Aprovado |
| `npm run typecheck` | Aprovado |
| `npm test` | 18/18 testes aprovados |
| `npm run build` | Aprovado |
| `npm audit --omit=dev --audit-level=high` | 0 vulnerabilidades altas ou críticas |

O ambiente de execução local desta análise usou Node 24.19.0 e emitiu aviso porque o projeto fixa Node `>=22.23.2 <23`. O CI continua usando 22.23.2.

## Concluído e testado

### Identidade e experiência

- tokens semânticos de cor, superfície, borda, sombra e raio;
- app shell azul-marinho/grafite com destaques elétricos controlados;
- circuitos em CSS na autenticação e no destaque da home;
- foco visível, navegação por teclado e suporte a `prefers-reduced-motion`;
- drawer mobile fechado por botão, toque fora ou `Escape`;
- tela de login preservada e alinhada à nova identidade;
- central de comando responsiva com ações rápidas, métricas, funil, pendências e catálogo de módulos;
- cards e ações filtrados por capabilities do backend.

### Backend e desempenho

- `GET /api/v1/shell`: identidade da empresa, organização ativa, papel, capabilities, regionalização e branding seguro;
- `GET /api/v1/dashboard`: métricas calculadas no servidor e isoladas por organização;
- `GET /api/v1/search`: busca projetada, limitada, rate-limited e isolada por tenant;
- pipeline da home calculado por `pipelineStageId` e `outcome` canônico;
- remoção do polling integral de 12 segundos;
- dashboard atualizado seletivamente quando a aba volta a ficar visível;
- `/api/workspace` legado carregado apenas ao abrir um módulo ainda não migrado;
- busca global não depende mais de baixar leads, vendas, produtos e documentos completos.

### Segurança e CI

- endpoints novos usam autorização deny-by-default e organização resolvida da sessão;
- cabeçalho de organização adulterado não troca o tenant em autenticação por senha;
- projeções de busca não retornam e-mail, telefone, conteúdo de documento ou custo;
- busca possui limite persistente de 60 solicitações por minuto por empresa, identidade e origem;
- CI agora gera SBOM CycloneDX e executa secret scanning com Gitleaks;
- auditoria de dependências continua bloqueando vulnerabilidades altas e críticas.

## Testes adicionados

O teste HTTP da VPS passou a validar comportamento real dos três endpoints novos:

- Empresa B não recebe lead, valor ou resultado de busca pertencente à Empresa C;
- o `organizationId` adulterado no cabeçalho não substitui a empresa ativa da sessão;
- as métricas do funil usam a etapa e o `outcome` do tenant correto;
- sessão revogada de usuário suspenso não acessa o dashboard.

Resultado final desta fase: lint aprovado, TypeScript aprovado, build aprovado e 18/18 testes aprovados.

## Arquivos principais

- `app/dashboard-command-center.tsx`
- `app/command-center.css`
- `app/central-client.tsx`
- `app/api/v1/shell/route.ts`
- `app/api/v1/dashboard/route.ts`
- `app/api/v1/search/route.ts`
- `lib/contracts/command-center.ts`
- `tests/vps-http.test.mjs`
- `.github/workflows/ci.yml`

## Migrations

Nenhuma migration foi criada nesta fase. O schema existente já possuía `pipeline_stage_id`, probabilidade e `outcome`. Múltiplos pipelines e administração completa do funil exigirão migrations novas e aditivas na Fase 4.

## Desempenho

Confirmado por arquitetura e teste:

- antes: uma resposta agregada com todas as coleções na entrada e a cada 12 segundos;
- depois: duas respostas projetadas na entrada (`shell` e `dashboard`), sem intervalo global; o workspace completo é carregado sob demanda.

Ainda não verificado: latência p50/p95 e redução de bytes com volume de produção. Esses números exigem massa de dados representativa e telemetria de produção; não foram inventados neste relatório.

## Implementado parcialmente

- APIs por domínio: shell, dashboard e busca estão separadas; demais módulos ainda usam `/api/workspace` ao serem abertos.
- tema por empresa: contrato e configurações seguras estão preparados; upload de logotipo/favicon e editor de tema ainda não foram implementados.
- navegação por capabilities: aplicada no frontend e confirmada pelo backend; a taxonomia fina solicitada ainda será expandida.
- home personalizável: a estrutura de widgets está modularizada, mas reordenação e persistência por usuário ainda não existem.

## Pendente

- Fase 4: entidade `pipelines`, múltiplos funis, regras de transição, versionamento concorrente, administração e Kanban por IDs;
- Fase 5: endpoints paginados para leads, oportunidades, vendas, tarefas, calendário e documentos;
- Fase 6: identificador imutável de usuário, `TenantContext` formal em todos os repositórios, RLS PostgreSQL e MFA;
- Fase 7: outbox/filas do WhatsApp, jobs de importação, observabilidade completa, LGPD e campos customizados;
- benchmark de carga e telemetria p50/p95;
- ensaio documentado de backup/restore em ambiente equivalente à produção.

## Riscos restantes

- módulos legados ainda concentram interface e mutações em arquivos extensos;
- alguns fluxos antigos ainda exibem o nome da etapa como campo de compatibilidade;
- SQLite/D1 não oferece RLS nativo; isolamento continua dependendo das policies e filtros da aplicação até a implantação PostgreSQL prevista;
- WhatsApp ainda envia de forma síncrona e precisa migrar para outbox idempotente;
- MFA administrativo ainda não existe;
- métricas históricas de tempo na etapa exigem uma tabela de eventos de transição.
