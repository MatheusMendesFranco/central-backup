# Relatório de diagnóstico técnico do CRM Central

**Data da auditoria:** 26 de agosto de 2026

**Repositório:** `MatheusMendesFranco/central-backup`

**Commit analisado:** `4337c147d8a00ada0030a4ef7e1989dd1df01657` (`main`)

**Escopo:** análise estática do código, configurações, migrações, documentação e histórico Git; instalação reproduzível; lint; checagem TypeScript; build; testes automatizados; auditoria de dependências de produção; comparação documental com CRMs de referência.
**Fora do escopo verificado:** infraestrutura e dados de produção, configuração real de D1/R2/OpenAI/WhatsApp, testes de intrusão, carga real, restore de backup e controles administrados pela plataforma de hospedagem.

## 1. Resumo executivo

O Central é um **protótipo funcional/alpha com boa amplitude de produto**, mas ainda **não está pronto para receber clientes reais em um SaaS multiempresa**. O projeto já demonstra direção de negócio: funil, leads, vendas, tarefas, calendário, documentos, WhatsApp, IA, importação e administração convivem em uma interface consistente. Há cuidados relevantes, como filtros por `organizationId` em grande parte das mutações, consultas parametrizadas via Drizzle, criptografia AES-GCM para o segredo do WhatsApp e uma migração futura de Supabase com RLS.

O risco, porém, está concentrado nas fundações. Quatro pontos devem bloquear um lançamento multiempresa:

1. **[Confirmado] Provisionamento crítico:** a primeira pessoa autenticada em uma instalação vazia torna-se automaticamente superadministradora da plataforma, sem allowlist efetiva, e duas primeiras requisições podem disputar esse bootstrap (`db/permissions.ts:75-108`).
2. **[Confirmado] Autorização de leitura insuficiente:** qualquer membro ativo recebe implicitamente `workspace:read`; o `GET /api/workspace` usa apenas essa permissão e retorna, em uma única resposta, dados de praticamente todos os módulos da empresa, incluindo leads, vendas, custos, mensagens do WhatsApp, erros de importação e logs (`db/permissions.ts:49-57`, `app/api/workspace/route.ts:130-205`).
3. **[Confirmado] Upload perigoso:** a API valida extensão, mas confia no MIME fornecido pelo cliente e o devolve inline no mesmo domínio. Um arquivo com extensão permitida e conteúdo/MIME HTML pode produzir XSS armazenado (`app/api/documents/route.ts:10-16`, `app/api/documents/route.ts:36-42`, `app/api/documents/route.ts:58-71`).
4. **[Confirmado] Base operacional frágil:** não há CI, 4 de 8 testes falham, existem 5 vulnerabilidades altas em dependências de produção e fluxos de negócio importantes não usam transações, fila, outbox ou idempotência.

**Recomendação de decisão:** suspender onboarding de clientes reais até concluir o P0, criar testes explícitos de isolamento entre duas empresas e permissões por módulo e provar backup/restore. Depois, evoluir o monólito modularmente; **uma reescrita total não é necessária**. A interface, os conceitos de domínio, Drizzle e grande parte dos componentes podem ser preservados, enquanto autenticação, autorização, persistência e contratos de API são reforçados por etapas.

### Avaliação geral

| Área | Nota atual (0–10) | Evidências | Principais riscos | Estado recomendado |
|---|---:|---|---|---|
| Arquitetura | 4,5 | Next/Vinext + Drizzle bem identificados; `route.ts` central tem 1.004 linhas | Monólito por arquivo, acoplamento UI/API/dados, duas persistências divergentes | Monólito modular com camadas e contratos claros |
| SaaS multiempresa | 5,0 | `organizationId` presente nas tabelas e na maioria dos filtros | Segurança apenas na aplicação D1; bootstrap crítico; migração Supabase incompleta | Contexto de tenant obrigatório + RLS + testes de isolamento |
| Segurança | 4,0 | SQL parametrizado, AES-GCM e chave de API no servidor | Leitura excessiva, upload/XSS, SSRF parcial, dependências vulneráveis | Defesa em profundidade, deny-by-default e validação central |
| Banco e integridade | 3,5 | Modelo funcional e migração Supabase mais forte | D1 sem FKs; operações parciais; índices esparsos | PostgreSQL/RLS ou D1 com invariantes e transações comprovadas |
| Backend e APIs | 4,0 | Rotas funcionais e filtros de tenant nas mutações | Endpoint agregado, payloads ad hoc, sem paginação/versionamento | APIs por domínio, schemas e paginação por cursor |
| Frontend e UX | 6,5 | Boa cobertura funcional, responsividade e estados visuais | Monólitos comprimidos, permissões pouco refletidas, acessibilidade parcial | Design system, módulos carregáveis e navegação orientada a RBAC |
| Testes e manutenção | 3,5 | Lint, TypeScript e build passam | 4/8 testes falham; testes frágeis por regex; sem CI | Pirâmide de testes e gate obrigatório de entrega |
| Performance e escala | 2,5 | Adequado apenas para pequeno volume | Carga integral a cada 12 s, N+1, sem filas/cache/jobs | Consultas incrementais, índices, filas e telemetria |
| Operação | 2,0 | Scripts de build/deploy existem | Sem CI/CD, SLO, health check, restore comprovado ou rollback documentado | Pipeline observável, runbooks e recuperação testada |
| LGPD e governança | 2,5 | Há logs de auditoria parciais | Sem retenção, anonimização, DSR, inventário ou offboarding seguro | Ciclo de vida de dados e trilha imutável por tenant |
| Flexibilidade | 4,0 | Estágios configuráveis e `customFields` na importação | Listas codificadas, sem campos/módulos/automação por empresa | Metadados versionados, feature flags e automações configuráveis |
| **Maturidade global** | **4,2** | Produto utilizável em demonstração controlada | Risco alto ao operar dados reais e múltiplos clientes | Beta privado somente após P0 e critérios de prontidão |

## 2. Visão geral da stack e arquitetura atual

### Stack encontrada

| Camada | Implementação atual | Observação |
|---|---|---|
| Interface | React 19.2.6, Next 16.2.6/Vinext, TypeScript 5.9.3, CSS próprio, Lucide | Interface rica, porém componentes e tipos estão concentrados em poucos arquivos |
| Runtime | Cloudflare Workers/Vinext/Vite | Configuração preparada para D1 e R2 em `.openai/hosting.json` |
| API | Route handlers do Next/Vinext | `/api/workspace` funciona como gateway monolítico de quase todo o domínio |
| Dados atual | Cloudflare D1 + Drizzle ORM | Banco compartilhado; isolamento lógico por `organizationId` |
| Dados futuro | Supabase/PostgreSQL, ainda não conectado à aplicação | Uma migração com RLS existe, mas não cobre todos os módulos atuais |
| Arquivos | Cloudflare R2 | Chaves prefixadas por organização; download intermediado pela aplicação |
| Integrações | OpenAI, Meta Cloud API e Evolution API | OpenAI e WhatsApp são executados no servidor |
| Testes | Node test runner + testes de fonte/HTML | Cobertura pequena e parte baseada em expressões regulares frágeis |

### Fluxo arquitetural atual

```mermaid
flowchart TD
    UI["React: estado quase integral + polling"] --> API["Rotas: workspace, documentos, IA, WhatsApp"]
    API --> AUTH["Identidade por headers + RBAC manual"]
    AUTH --> D1["D1 compartilhado: filtros organizationId"]
    API --> R2["R2: documentos"]
    API --> EXT["OpenAI / Meta / Evolution"]
```

O navegador solicita o workspace completo na carga e novamente a cada 12 segundos (`app/central-client.tsx:67-68`). O servidor consulta várias tabelas integralmente para o tenant (`app/api/workspace/route.ts:137-160`) e devolve um agregado grande. Esse formato reduz o tempo inicial de desenvolvimento, mas acopla módulos, amplia a superfície de vazamento e faz custo/latência crescerem aproximadamente com **usuários ativos × entidades por empresa × frequência de polling**.

### Organização e documentação

- **[Confirmado]** A separação por rotas, `db/`, componentes e migrações torna o projeto navegável.
- **[Confirmado]** `README.md` e `docs/SUPABASE_VPS.md` documentam a diferença entre a autenticação atual da plataforma e o futuro Supabase.
- **[Confirmado]** Não foram encontrados `AGENTS.md`, OpenAPI, ADRs, política de segurança, guia de contribuição, licença ou workflows em `.github/workflows`.
- **[Confirmado]** Há duplicação de tipos entre componentes e linhas excepcionalmente longas; foram encontradas 187 linhas de frontend acima de 300 caracteres, com máximo superior a 5 mil caracteres. Isso dificulta revisão e testes unitários.

## 3. Principais qualidades

1. **Cobertura funcional coerente.** O produto já reúne funil, importação, histórico, vendas, metas, tarefas, calendário, documentos, WhatsApp e IA em uma experiência integrada.
2. **Tenant já é um conceito central.** Quase todas as tabelas D1 possuem `organizationId`, e a maior parte das mutações combina ID do registro com empresa na cláusula `WHERE`.
3. **Defesas úteis já presentes.** Drizzle reduz risco de injeção SQL; o endpoint solicitado pelo cliente só é aceito após conferir membership (`db/permissions.ts:114-151`); chaves da OpenAI não vão ao navegador; o segredo do WhatsApp usa AES-GCM (`db/secrets.ts:17-38`).
4. **Preparação conceitual para RLS.** A migração Supabase cria funções de membership/permissão, habilita RLS e usa FKs e checks (`supabase/migrations/202608260001_multi_tenant_crm.sql:60-107`, `supabase/migrations/202608260001_multi_tenant_crm.sql:386-485`).
5. **Preocupação com dados não confiáveis na IA.** O prompt de sistema ordena tratar dados do CRM como conteúdo não confiável e mantém ferramentas de leitura (`app/api/ai/chat/route.ts:23-27`).
6. **Interface responsiva.** Existem layouts específicos para desktop/mobile, estados vazios, toasts e foco visível (`app/globals.css:6`).
7. **Baseline técnico saudável em parte.** Instalação, lint, TypeScript e build completam sem erro no commit auditado.

## 4. Problemas críticos e riscos imediatos

### Tabela consolidada de problemas

| ID | Problema | Evidência no código | Severidade | Impacto | Recomendação | Esforço | Prioridade |
|---|---|---|---|---|---|---|---|
| SEC-01 | Primeiro usuário vira superadministrador sem allowlist e com condição de corrida | `db/permissions.ts:75-108`; variáveis de bootstrap declaradas, mas não aplicadas em `db/runtime.ts:7-42` | **Crítica** | Tomada completa de instalação nova | Bootstrap explícito, token one-shot/allowlist, lock transacional e desativação permanente após setup | Médio | **P0** |
| SEC-02 | Todo membro pode ler dados de todos os módulos de sua empresa | `db/permissions.ts:49-57`; `app/api/workspace/route.ts:130-205` | **Alta** | Exposição interna de vendas, custos, mensagens, auditoria e documentos | Endpoints/serializadores por módulo e autorização por ação/campo, deny-by-default | Médio | **P0** |
| SEC-03 | MIME de upload é controlado pelo cliente e arquivo é servido inline | `app/api/documents/route.ts:10-16`, `app/api/documents/route.ts:36-42`, `app/api/documents/route.ts:58-71` | **Alta** | XSS armazenado, conteúdo malicioso e comprometimento de sessão | Verificar magic bytes, renomear, quarentena/AV, download attachment ou domínio isolado, `nosniff` | Médio | **P0** |
| SEC-04 | Cinco vulnerabilidades altas em dependências de produção | `package.json:19-24`, `package-lock.json`; `npm audit --omit=dev` em 26/08/2026 | **Alta** | DoS/SSRF/bypass conforme caminho atingível; planilhas incluem prototype pollution/ReDoS | Atualizar Next para versão corrigida; substituir/atualizar `xlsx`; revisar advisories e repetir audit | Médio | **P0** |
| SEC-05 | Proteção SSRF da URL Evolution não cobre DNS, IPv6 privada, rebinding e redirects | `app/api/whatsapp/route.ts:21-64` | **Alta** | Acesso a serviços internos/metadados a partir do worker | Allowlist por tenant, resolver/validar IP, bloquear redirects ou revalidá-los, egress policy | Médio | **P0** |
| DATA-01 | D1 não declara FKs nem invariantes compostas de tenant | `db/schema.ts:9-438`; nenhuma chamada `.references()` | **Alta** | Órfãos e relações entre empresas por erro de programação | FKs, constraints compostas e testes de integridade; priorizar PostgreSQL/RLS | Grande | **P1** |
| DATA-02 | Fluxos multi-etapa não usam transação/outbox/idempotência | `app/api/workspace/route.ts:529-616`, `app/api/workspace/route.ts:623-640`, `app/api/workspace/route.ts:674-692`, `app/api/workspace/route.ts:961-995`; `app/api/documents/route.ts:71-107`; `app/api/whatsapp/route.ts:91-109` | **Alta** | Estado parcial, duplicações e perda lógica após falha | Unit of Work, transações/batches, chaves idempotentes e reconciliação | Grande | **P1** |
| DATA-03 | Migração Supabase não cobre todos os módulos D1 | `db/schema.ts:13-438` versus `supabase/migrations/202608260001_multi_tenant_crm.sql:143-485` | **Alta** | Cutover com perda de recursos/dados ou persistências divergentes | Matriz tabela-a-tabela, migração incremental, dupla leitura controlada e reconciliação | Grande | **P1** |
| PERF-01 | Workspace completo é recarregado a cada 12 segundos sem paginação | `app/central-client.tsx:67-68`; `app/api/workspace/route.ts:137-205` | **Alta** | Read amplification, payload crescente, latência e custo | APIs incrementais por domínio, cursor, ETag/SSE seletivo e pausa em aba oculta | Grande | **P1** |
| QA-01 | Suite falha e não existe CI | `tests/rendered-html.test.mjs:7-38`; `tests/security-regression.test.mjs:7-55`; ausência de `.github/workflows` | **Alta** | Regressões entram sem bloqueio; confiança falsa | Corrigir expectativas, substituir regex por testes comportamentais e criar pipeline obrigatório | Médio | **P1** |
| AUTH-01 | Login atual depende de headers da plataforma e não oferece ciclo de identidade próprio | `app/chatgpt-auth.ts:19-35`; `README.md` | **Média** | Fora da hospedagem atual faltam reset, MFA, revogação e política de sessão | Supabase Auth/OIDC; IDs imutáveis; convites; MFA para privilegiados | Grande | P1 |
| API-01 | Validação de payload é ad hoc e sem limites uniformes | `app/api/workspace/route.ts` e casts de `request.json()` | **Média** | Dados inválidos, abuso de tamanho e comportamento inconsistente | Schemas Zod/Valibot, limites e erros RFC 9457 | Médio | P1 |
| API-02 | Erros internos/provedor são devolvidos ao cliente | `app/api/documents/route.ts:44-46`, `app/api/documents/route.ts:109-110`; `app/api/whatsapp/route.ts:111-115` | **Média** | Vazamento de topologia/detalhes e UX inconsistente | IDs de incidente, mensagens públicas estáveis e detalhes somente em log protegido | Pequeno | P1 |
| WA-01 | Envio WhatsApp síncrono, sem fila, retry, webhook ou idempotência | `app/api/whatsapp/route.ts:41-115` | **Alta** | Mensagem duplicada/perdida, spam e difícil reconciliação | Outbox + worker + chave idempotente + status/webhook assinado | Grande | P1 |
| PERF-02 | Importação faz operações sequenciais e N+1, até 2.000 linhas | `app/api/workspace/route.ts:529-616` | **Média** | Timeout, custo alto e lote parcialmente processado | Job assíncrono, staging, validação em lote, checkpoint e relatório | Grande | P1 |
| DB-01 | Índices não acompanham consultas centrais | `db/schema.ts:37-438` e filtros do workspace | **Média** | Full scans em leads, vendas, tarefas e agenda | Índices compostos orientados por consulta e plano medido | Médio | P1 |
| SEC-06 | Não foram encontrados CSP, HSTS, `nosniff`, Referrer/Permissions Policy, Origin/CSRF explícitos | `next.config.ts`, `vite.config.ts`, `worker.ts`, rotas `app/api/**` | **Média** | Menor defesa em profundidade; proteção de sessão da hospedagem não foi verificada | Cabeçalhos centralizados, cookies seguros no IdP e proteção Origin/CSRF | Pequeno | P1 |
| GOV-01 | Sem retenção, anonimização, DSR, offboarding ou descarte integral | modelos de leads, WhatsApp, documentos e IA; `docs/SUPABASE_VPS.md:76-91` é apenas recomendação | **Alta** | Descumprimento contratual/LGPD e dados residuais | Política por classe, export/delete por tenant, legal hold e jobs verificáveis | Grande | P1 |
| OPS-01 | Sem SLO, métricas, tracing, health check, runbooks ou restore testado | ausência no repositório; apenas `console.error` pontual | **Alta** | Incidente não detectado, MTTR alto, recuperação incerta | Observabilidade com tenant-safe logging, alertas, runbooks e restore periódico | Grande | P1 |
| AI-01 | Dados pessoais são enviados ao provedor e conversas ficam armazenadas sem governança completa | `app/api/ai/chat/route.ts:23-213`; `db/schema.ts:345-386` | **Média** | Privacidade, retenção e base legal indefinidas | Consentimento/configuração por tenant, minimização/redação e política de exclusão | Médio | P2 |
| UX-01 | Elementos clicáveis não semânticos e modais sem ciclo de foco comprovado | `app/lead-base-v2.tsx:114-116`; `app/expansion-modules.tsx:173` | **Média** | Barreiras para teclado e leitor de tela | Botões/links semânticos, dialog acessível, foco/Escape e testes axe | Médio | P2 |
| FLEX-01 | Regras de negócio, locale e listas são codificadas no frontend | `app/central-client.tsx:38-53`; `app/timezone.ts:1`; `app/lead-base-v2.tsx:146` | **Média** | Customização cara e divergência do pipeline configurável | Catálogo por tenant e metadados versionados | Grande | P2 |
| OPS-02 | `.npmrc` desliga audit na instalação | `.npmrc:1` | **Baixa** | Vulnerabilidades passam despercebidas no fluxo padrão | Rodar audit/SCA como job explícito e manter exceções documentadas | Pequeno | P2 |

### Estado da evidência

- **Confirmado:** SEC-01 a SEC-04, DATA-01 a DATA-03, PERF-01/02, QA-01, API-01/02, WA-01, DB-01, GOV-01, AI-01, UX-01, FLEX-01 e OPS-02 são observáveis diretamente no commit ou nos comandos reproduzidos.
- **Indício forte, exploração não executada:** SEC-05 e SEC-06. A defesa implementada é incompleta/ausente no repositório, mas a exposição de rede e as garantias do proxy/hosting não foram verificadas.
- **Não verificado em produção:** existência e qualidade de backups, criptografia gerenciada de D1/R2, configuração de cookies, WAF, secrets, egress, logs, alertas e rollback. A ausência de código no repositório não prova ausência na plataforma.

### Cenários realistas de impacto, sem exploração

- **SEC-01:** uma instalação pública é acessada por terceiro antes do proprietário; essa identidade cria o primeiro membership como `Super administrador` e passa a enxergar todas as empresas ativas. Em corrida, duas identidades distintas podem observar o banco vazio e ambas receber privilégio.
- **SEC-02:** um SDR com apenas permissão comercial abre diretamente `GET /api/workspace`; a resposta inclui custos de vendas, mensagens do WhatsApp, erros de importação e logs que sua função não deveria consultar.
- **SEC-03:** um membro envia conteúdo HTML com nome `proposta.pdf` e MIME `text/html`; outro usuário abre o documento e o navegador pode executar o conteúdo na origem autenticada.
- **DATA-02/WA-01:** o provedor aceita a mensagem, mas o insert local falha; a interface mostra erro e a pessoa tenta novamente, enviando mensagem duplicada sem registro confiável da primeira.
- **SEC-05:** alguém autorizado a configurar a Evolution aponta um hostname controlado para endereço interno ou usa redirect; a aplicação realiza a requisição server-side. A atingibilidade concreta depende do egress do ambiente e não foi testada.

### Verificações reproduzidas

| Comando | Resultado no commit auditado |
|---|---|
| `npm run install:ci` | Sucesso; 525 pacotes instalados |
| `npm run lint` | Sucesso |
| `npx tsc --noEmit` | Sucesso |
| `npm run build` | Sucesso; validação de artefato também passou |
| `npm test` | **Falha:** 8 testes, 4 aprovados e 4 reprovados |
| `npm audit --omit=dev` | **Falha de segurança:** 5 vulnerabilidades altas, 0 críticas em produção |

As quatro falhas de teste são: expectativa obsoleta do meta `codex-preview`; duas verificações de autorização acopladas à assinatura textual antiga da função; e uma expectativa de bootstrap ligada a nomes/equipe de demonstração já removidos. Isso revela tanto testes desatualizados quanto uma estratégia que inspeciona fonte por regex em vez de provar comportamento.

## 5. Diagnóstico de arquitetura

### Avaliação

O desenho atual é um **monólito de implantação com concentração excessiva por arquivo**, não um monólito modular. Essa escolha é recuperável: a implantação única combina bem com o estágio do produto, mas os limites internos precisam ser estabelecidos antes de aumentar a equipe, volume ou variedade de clientes.

`app/api/workspace/route.ts` reúne autorização, serialização, validação, regras de importação, calendário, pipeline, CRUD e auditoria em 1.004 linhas. `app/central-client.tsx`, `app/crm-upgrade.tsx`, `app/calendar-native.tsx` e `app/expansion-modules.tsx` misturam tipos, chamadas de rede, estado e apresentação. Como resultado:

- uma alteração em permissão ou entidade afeta um endpoint agregado e vários consumidores;
- o frontend recebe mais dados do que cada tela necessita;
- as regras são duplicadas entre UI, rota e schema;
- testes unitários precisam contornar módulos grandes;
- falhas de uma integração podem ficar acopladas ao fluxo síncrono da requisição.

### Preservar, refatorar e substituir

| Decisão | Elementos | Justificativa |
|---|---|---|
| Preservar | React/TypeScript, design visual, conceitos de domínio, Drizzle, R2, componentes funcionais | Há valor de produto e não existe evidência que justifique reescrita total |
| Refatorar | `/api/workspace`, tipos duplicados, polling, importação, calendário, autorização e serialização | Precisam de limites por domínio, contratos e políticas testáveis |
| Substituir gradualmente | Bootstrap de admin; armazenamento D1 sem invariantes para produção multiempresa; upload inline inseguro | São fundações de segurança/integridade, não apenas débitos cosméticos |
| Adicionar | CI/CD, observabilidade, fila/outbox, schemas de entrada, feature flags e jobs de retenção | Capacidades operacionais ausentes |

### Acoplamentos prioritários

1. **HTTP → regra → SQL:** extrair `TenantContext`, políticas, casos de uso e repositórios.
2. **Resposta do workspace → toda a aplicação:** criar endpoints `leads`, `pipeline`, `sales`, `tasks`, `calendar`, `documents`, `admin` e `integrations` com projeções mínimas.
3. **Provedor externo → transação de usuário:** registrar intenção no outbox, responder com status e processar em worker.
4. **Listas da UI → regras:** servir configurações/metadados versionados por empresa.

## 6. Diagnóstico de multi-tenancy

### O que já funciona

- O schema D1 acrescenta `organizationId` a todas as tabelas de domínio (`db/schema.ts:9-438`).
- O cliente envia a organização selecionada em `x-central-organization-id` (`app/tenant-fetch.ts:3-20`).
- O backend não confia isoladamente nesse header: ele verifica se a organização solicitada está no conjunto acessível ao usuário (`db/permissions.ts:114-151`).
- A maioria das atualizações e exclusões filtra simultaneamente pelo ID do registro e pelo tenant.
- Arquivos R2 usam prefixo `organizations/{organizationId}/...` (`app/api/documents/route.ts:70`).

### Lacunas

1. **Isolamento depende de disciplina manual.** D1 não oferece RLS no modelo usado, e o schema não declara FKs/constraints que garantam que um lead e seu estágio pertençam à mesma empresa. Uma consulta esquecida pode atravessar tenants.
2. **Valor default perigoso.** O helper `tenant()` usa `organizationId NOT NULL DEFAULT "org-central"` (`db/schema.ts:9-11`). Novos inserts sem tenant podem cair silenciosamente na empresa central.
3. **Migração histórica ampla.** `drizzle/0005_bright_grey_gargoyle.sql:95-129` adiciona a organização default a muitas tabelas, sem validação de backfill ou reconciliação demonstrada.
4. **Supabase incompleto.** A futura migração omite módulos atuais como settings, nichos, links de pipeline, erros de importação, equipe, calendário, documentos e IA. Ela não pode substituir o D1 sem uma segunda etapa.
5. **Membership duplicado.** `organization_members` controla acesso enquanto `team_members` representa equipe. Inserções tentam manter ambos, mas não existe FK/identidade canônica que impeça divergência (`app/api/workspace/route.ts:246-247`).
6. **Escala de plataforma admin.** Para um usuário não plataforma, a autorização carrega todas as organizações e filtra em memória (`db/permissions.ts:130-132`).

### Veredito

O sistema está **parcialmente preparado conceitualmente**, mas não é multi-tenant seguro em produção. Antes de atender clientes reais, cada acesso deve atravessar um `TenantContext` obrigatório, a persistência deve reforçar a fronteira, e uma suite automatizada precisa tentar acesso cruzado por IDs, listas, agregações, arquivos, exportações e integrações.

### Teste de isolamento mínimo obrigatório

Criar Tenant A e Tenant B com usuários, leads, venda, documento, mensagem, calendário e credencial distintos. Para cada rota e ação:

- usar ID de B com sessão de A e exigir `404` ou `403` consistente;
- omitir e adulterar `x-central-organization-id`;
- testar membro suspenso, membership removido e platform admin;
- conferir que listas, contagens, buscas, exportações, logs e IA nunca incluem B;
- executar os mesmos casos diretamente no banco Supabase e confirmar que RLS bloqueia acesso.

## 7. Diagnóstico de segurança

### Autenticação e sessão

`app/chatgpt-auth.ts:19-35` confia nos headers de identidade injetados pela hospedagem. Isso pode ser adequado dentro do ambiente que remove headers do cliente e os reinsere após autenticar, mas essa propriedade pertence à infraestrutura e **não foi verificada**. O próprio README reconhece que uma hospedagem independente precisa trocar esse mecanismo por Supabase Auth.

Os helpers de login/logout constroem caminhos relativos e validam o retorno (`app/chatgpt-auth.ts:47-77`), e o teste de redirecionamento anônimo passa. Não há armazenamento de senha na aplicação atual porque a identidade é delegada; também não há, no repositório, cadastro por senha, recuperação, política de senha, MFA ou revogação própria. Esses itens não são falhas do fluxo hospedado em si, mas são requisitos ainda não implementados para o cenário independente descrito pelo produto.

Para produção independente, usar um provedor de identidade com:

- ID imutável em vez de email como chave de autorização;
- convite com expiração, revogação e aceite explícito;
- MFA obrigatório para platform admin e recomendado para admin do tenant;
- rotação/revogação de sessão, proteção contra enumeração e rate limit;
- trilha de login, troca de papel e elevação de privilégio.

### Autorização

O maior defeito é de **autorização por função/propriedade**. `hasPermission` considera `workspace:read` e `users:read` verdadeiros para qualquer membro (`db/permissions.ts:49-57`). O endpoint agregado checa somente `workspace:read` e consulta/retorna todas as áreas (`app/api/workspace/route.ts:130-205`). A UI esconder Administração não corrige a API (`app/central-client.tsx:38-43`, `app/central-client.tsx:86`).

A solução deve combinar:

1. política deny-by-default com `resource:action` (`leads:read`, `sales:read_cost`, `whatsapp:read_body`, `audit:read`);
2. escopo de registro (próprio, equipe, unidade, empresa);
3. projeções/serializadores que removam campos sensíveis;
4. mesma política na listagem, detalhe, busca, exportação, IA e eventos em tempo real;
5. testes matriciais de papel × ação × escopo × tenant.

Esse desenho converge com o controle granular documentado por [Salesforce para objetos/perfis](https://help.salesforce.com/s/articleView?id=platform.users_profiles_object_perms.htm&language=en_US&type=5), [Pipedrive para permission sets](https://support.pipedrive.com/en/article/permission-sets) e [Microsoft Dataverse para papéis e privilégios](https://learn.microsoft.com/en-us/power-platform/admin/security-roles-privileges).

### Uploads e documentos

A extensão e o tamanho de 15 MB são verificados, mas `file.type` é persistido e usado como `Content-Type` na resposta inline. Conforme a [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html), o MIME do cliente é trivialmente falsificável.

Fluxo recomendado: upload para bucket de quarentena; nome gerado pelo servidor; magic-byte/parser seguro; limite descompactado para planilhas; varredura antimalware; hash; promoção para bucket privado; download com `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` e autorização novamente no instante do acesso. Preview deve ocorrer em origem sandboxada, nunca no domínio autenticado do CRM.

### SSRF e integrações

A validação da Evolution exige HTTPS e bloqueia alguns hosts/IPs locais, o que é positivo. Entretanto, `fetch` segue redirects e a função não demonstra resolução e validação de todos os endereços DNS/IPv6. Isso não satisfaz a defesa completa recomendada na [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html). Preferir hosts aprovados por administrador, egress restrito e revalidação após resolução/redirect.

### Dependências e supply chain

Em 26/08/2026, `npm audit --omit=dev` encontrou cinco vulnerabilidades altas. As diretas mais importantes são:

- Next 16.2.6 abaixo das versões corrigidas reportadas para múltiplos advisories; atualizar para a release compatível corrigida e retestar o runtime Vinext.
- `xlsx` 0.18.5 afetado por [prototype pollution](https://github.com/advisories/GHSA-4r6h-8v6p-xvw6) e [ReDoS](https://github.com/advisories/GHSA-5pgg-2g8v-p4x9), sem correção disponível no registro npm indicado pelo audit. Como a aplicação lê planilhas do usuário, substituir a biblioteca ou usar uma distribuição suportada/isolada é P0.

Não foram encontrados tokens OpenAI/GitHub, chaves privadas ou valores não vazios dos secrets conhecidos no histórico Git por busca direcionada. Isso é **evidência limitada**, não substitui Gitleaks/TruffleHog e rotação preventiva.

### Cabeçalhos, CSRF e rate limiting

Não há configuração explícita de CSP, HSTS, `X-Content-Type-Options`, Referrer Policy ou Permissions Policy. Seguir a [OWASP HTTP Headers Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html). Também não há verificação explícita de Origin/CSRF nas mutações; a necessidade exata depende do cookie e proxy da plataforma, que não foram inspecionados. Para cookies, adotar SameSite adequado, token/Origin e as recomendações da [OWASP CSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

Não foi encontrada política CORS explícita nem um `Access-Control-Allow-Origin: *`; o comportamento atual aparenta ser same-origin, mas headers eventualmente adicionados no edge são **não verificados**. As queries observadas usam o query builder parametrizado do Drizzle e não foi encontrado SQL bruto construído com entrada do usuário, reduzindo o risco de SQL Injection. Logs usam principalmente erros/IDs, porém mensagens de provedor e conteúdo de CRM podem aparecer em detalhes persistidos; antes da observabilidade central, definir redaction e proibir tokens, corpos de mensagem e PII desnecessária.

Apenas IA possui limite de 30 mensagens por hora, calculado no banco sem reserva atômica (`app/api/ai/chat/route.ts:112-114`). Login, workspace, importação, uploads e WhatsApp precisam de quotas distribuídas por IP, usuário, tenant e operação, com limites de custo e resposta `429`.

## 8. Banco de dados e integridade

### Modelo D1 atual

O schema contém 29 tabelas de negócio/suporte: organizações, memberships, pipeline, produtos, leads, vendas, tarefas, metas, settings, auditoria, importação, equipe, calendário, documentos, IA, WhatsApp e atividades (`db/schema.ts:13-438`). A cobertura de domínio é boa, porém nenhuma relação usa `.references()`. `updatedAt` é default de criação, sem trigger; cada fluxo precisa lembrar de atualizá-lo.

Índices existem em alguns pontos (membership, estágio, nicho, links, WhatsApp e atividades), mas faltam compostos para as consultas dominantes, por exemplo:

- `leads(organization_id, stage, follow_up_at)`;
- `sales(organization_id, sale_date)`;
- `tasks(organization_id, status, due_at)`;
- `calendar_events(organization_id, starts_at, ends_at)`;
- `documents(organization_id, archived, updated_at)`;
- `ai_messages(organization_id, conversation_id, created_at)`.

Os índices finais devem ser definidos após `EXPLAIN` e telemetria, não apenas por intuição.

### Transações e consistência

Não foi encontrado uso de `transaction` ou `batch`. Os seguintes fluxos podem terminar parcialmente:

- upload R2 bem-sucedido seguido de falha no insert do documento/versão;
- envio ao WhatsApp bem-sucedido seguido de falha ao gravar mensagem/atividade;
- importação interrompida após processar parte das linhas;
- conversão pipeline → lead/link/importado;
- exclusões com dependentes em várias tabelas.

Exclusão lógica é inconsistente: documentos usam status, conversas de IA são arquivadas e várias entidades comerciais são removidas fisicamente. Sem uma política única, histórico pode desaparecer onde deveria ser preservado ou permanecer onde deveria ser eliminado. Definir por entidade: archive, soft delete, hard delete/anonymize, cascade e prazo.

Para operações locais, usar transação. Para banco + R2/provedor, usar saga/outbox com estados (`pending`, `processing`, `succeeded`, `failed`, `compensating`) e reconciliação. Chaves de idempotência devem ser únicas por tenant e operação.

### D1 versus Supabase

| Critério | D1 atual | Migração Supabase | Decisão sugerida |
|---|---|---|---|
| Isolamento | Filtro manual no código | RLS por membership/permissão | Supabase é a base mais segura para SaaS multiempresa |
| Integridade | Sem FKs declaradas | UUID, FKs, checks e trigger cross-tenant | Preservar conceitos e portar todas as invariantes |
| Cobertura | Todos os módulos atuais | Apenas núcleo comercial/WhatsApp/auditoria | Completar schema e plano de dados antes do cutover |
| Operação | Simples no Workers | Mais recursos de auth/SQL/RLS | Validar latência, pooling, backup e custo com carga real |

A migração Supabase cria `private.whatsapp_credentials` e revoga acesso de `anon/authenticated` (`supabase/migrations/202608260001_multi_tenant_crm.sql:325-336`), o que é melhor do que guardar ciphertext na mesma superfície de tabelas públicas. Ainda faltam versão de chave, rotação, recriptografia e procedimento de incidente.

## 9. Backend e APIs

### Contratos

As APIs aceitam `request.json()` convertido para objetos genéricos e fazem coerções locais. Faltam schemas compartilhados, enumerações canônicas, limites de string/coleção, normalização e respostas de erro estáveis. Criar contratos versionados por domínio, gerar tipos para o frontend e retornar problemas no padrão `application/problem+json` sem mensagens internas.

### Desenho recomendado

Exemplo de decomposição sem microserviços:

- `/api/v1/leads`, `/pipeline`, `/sales`, `/tasks`;
- `/api/v1/calendar/events`;
- `/api/v1/documents` e `/documents/{id}/download`;
- `/api/v1/integrations/whatsapp/messages`;
- `/api/v1/admin/members`, `/roles`, `/audit`;
- `/api/v1/ai/conversations`.

Cada rota deve declarar `permission`, schema, projeção de saída, limite, paginação e idempotência. Listas usam cursor estável `(updated_at, id)`; contagens e dashboards são endpoints agregados dedicados, não efeito de baixar todas as linhas.

### WhatsApp

O envio síncrono atual mistura validação, acesso ao segredo, chamada ao provedor e persistência (`app/api/whatsapp/route.ts:41-115`). O fluxo alvo é:

1. validar tenant, lead, consentimento/template e quota;
2. inserir mensagem + outbox na mesma transação;
3. worker envia com chave idempotente;
4. webhook assinado atualiza `sent/delivered/read/failed`;
5. retry exponencial e dead-letter queue;
6. reconciliação periódica e auditoria.

### IA

As consultas são tenant-scoped, mas ferramentas carregam tabelas inteiras e filtram em memória (`app/api/ai/chat/route.ts:58-87`). Substituir por queries agregadas/limitadas e impor permissão equivalente à tela: a IA não pode revelar um campo que o usuário não pode ler diretamente. Registrar uso/custo por tenant, redigir PII quando possível e permitir desativação/retention por organização.

## 10. Frontend e experiência

### Pontos fortes

- Navegação ampla e consistente para um produto ainda pequeno.
- Layouts responsivos, visual de cards/tabelas e feedback via toast.
- Busca global e visão consolidada úteis para operação comercial.
- `focus-visible` global presente (`app/globals.css:6`).

### Problemas de engenharia e UX

1. **Estado excessivo no cliente.** Quase todo o workspace é mantido e recalculado no navegador; o polling não tem cancelamento, pausa por visibilidade ou atualização incremental.
2. **Permissão tratada como navegação.** A interface mostra quase todos os módulos independentemente das permissões; segurança deve vir da API, mas uma UI orientada a capacidade também reduz erro e frustração.
3. **Hardcodes.** BRL, `pt-BR`, `America/Sao_Paulo`, papéis, status, fontes e listas de estágio estão espalhados (`app/central-client.tsx:38-53`, `app/timezone.ts:1`). O pipeline configurável no banco pode divergir das opções codificadas.
4. **Acessibilidade parcial.** Linhas/artigos clicáveis sem semântica de botão (`app/lead-base-v2.tsx:114-116`), botões apenas com ícone e modais sem foco/Escape/restauração comprovados. Não existe tratamento de `prefers-reduced-motion`.
5. **Manutenibilidade.** Componentes compactados, tipos duplicados e callbacks inline dificultam testes e revisão.
6. **Exportação ampla.** O CSV usa chaves do primeiro objeto; projeções vindas do backend podem incluir campos internos, contrariando minimização (`app/central-client.tsx:85`).

A página inicial exige identidade e redireciona o anônimo (`app/page.tsx:6-12`), mas a interface de login pertence à plataforma atual. Para o produto independente, ainda será preciso desenhar login, convite, recuperação, MFA e mensagens de suspensão/tenant inativo sem revelar se um email existe.

### Direção

Adotar React Query/SWR ou camada equivalente para cache por endpoint; componentes por domínio; formulários gerados de schema; design tokens/tema por tenant; rotas lazy; permissões como capabilities; i18n/moeda/timezone por organização; e testes com teclado, leitor de tela e axe. Evitar um redesign antes de corrigir autorização e carga de dados.

## 11. Testes e qualidade

### Situação encontrada

| Grupo | Resultado | Diagnóstico |
|---|---|---|
| Lint | Passou | Baseline útil de estilo/erros estáticos |
| TypeScript | Passou | Tipagem compila, embora haja casts e tipos duplicados |
| Build | Passou | Artefato Vinext foi gerado e validado |
| Render/HTML | 1 falha, 1 sucesso | Teste espera metadata de preview removida; redirecionamento anônimo passa |
| Regressão de segurança por fonte | 3 falhas, 1 sucesso | Expressões regulares dependem da forma exata do código, não do comportamento |
| Política de timezone | 2 sucessos | São os testes unitários comportamentais mais sólidos do conjunto |
| Integração/E2E/isolamento/carga | Não encontrado | Lacuna crítica para SaaS com dados sensíveis |

Os testes de segurança em `tests/security-regression.test.mjs:7-55` leem arquivos como texto e procuram assinaturas exatas. Uma mudança segura — por exemplo, adicionar o segundo argumento a `authorizeWorkspace` — quebra o teste, enquanto uma implementação insegura que preserve o texto pode passar. Esses checks podem continuar como lint complementar, mas não devem ser a prova principal.

Não foram encontrados factories/builders, fixtures multi-tenant reutilizáveis, seed de teste isolado, guia de contribuição ou procedimento de onboarding técnico. Criar builders que obriguem `organizationId` e identidades A/B reduz a chance de um novo teste nascer sem fronteira de tenant.

### Pirâmide recomendada

1. **Unidade:** políticas de RBAC, normalização, dinheiro, datas/timezone, transições de estágio, deduplicação e schemas.
2. **Banco/integração:** repositórios reais com duas organizações; constraints; RLS; transações; outbox; migrações para frente e para trás quando suportado.
3. **Contrato:** requests/responses, paginação, erros e permissões para todas as rotas.
4. **E2E:** login/convite, importação, funil, venda, documento, calendário, WhatsApp e administração.
5. **Segurança:** BOLA/BFLA, upload, SSRF, CSRF, rate limit, sessão suspensa e exportação.
6. **Não funcional:** acessibilidade, carga, concorrência, restore e falha de provedor.

### Gate de CI mínimo

Em pull requests: instalação imutável, lint, TypeScript, unit/integration, build, teste de migração, audit/SCA, secret scan e geração de SBOM. Na branch principal: E2E, deploy em staging, smoke test e aprovação para produção. Nenhuma falha atual deve ser marcada como “permitida” sem owner, justificativa e prazo.

Metas iniciais úteis: 100% dos casos de autorização de alto risco cobertos; 100% das migrações exercitadas em banco vazio e snapshot anonimizado; cobertura de linha é secundária, mas um piso de 70% nos serviços de domínio evita zonas cegas. A meta deve subir com criticidade, não incentivar testes triviais.

## 12. Performance, escalabilidade e operação

### Gargalos confirmados

- `GET /api/workspace` dispara consultas para quase todas as tabelas e não pagina as entidades principais (`app/api/workspace/route.ts:137-160`).
- O frontend repete essa operação a cada 12 segundos (`app/central-client.tsx:67-68`), inclusive quando pouca coisa mudou.
- A importação percorre até 2.000 registros, realizando verificações/inserts sequenciais (`app/api/workspace/route.ts:529-616`).
- Conflitos de calendário carregam eventos da organização e filtram no processo (`app/api/workspace/route.ts:105-127`).
- Ferramentas de IA carregam tabelas e filtram/agregam em memória (`app/api/ai/chat/route.ts:58-87`).
- Não há fila, cache compartilhado, materialização de métricas, jobs, tracing ou métricas de produto/operação no repositório.

Não é possível afirmar um limite de usuários sem teste de carga e métricas reais. Estruturalmente, entretanto, o payload e as leituras crescem com todos os registros da empresa; portanto a arquitetura tende a degradar bem antes de um CRM paginado e incremental.

| Cenário | Leitura técnica, não uma medição | Condição para avançar |
|---|---|---|
| Dezenas de empresas pequenas | Pode funcionar em beta controlado, desde que P0 esteja fechado | Limites de volume, monitoramento, paginação inicial e suporte próximo |
| Centenas de empresas | Polling integral e jobs síncronos tendem a elevar custo/latência de forma material | APIs incrementais, índices medidos, fila, quotas e SLOs |
| Milhares de empresas | O desenho atual não é defensável sem mudança estrutural | Banco/RLS dimensionado, workers, particionamento quando medido, autoscaling e operação 24×7 |

Cloudflare Workers favorece escala horizontal da camada stateless, mas isso não compensa consultas/payloads integrais nem resolve consistência. O banco, as integrações e os jobs precisam ser desenhados separadamente para backpressure e quotas por tenant.

### Plano de medição

| Jornada | Métrica | Meta inicial proposta |
|---|---|---|
| Abrir dashboard | p95 API e LCP | API < 500 ms e LCP < 2,5 s em staging representativo |
| Listar leads | p95 + tamanho | < 400 ms e < 200 KB por página |
| Mover etapa | p95 + erro | < 300 ms; erro < 0,5% |
| Importar 2.000 linhas | conclusão e memória | assíncrono; progresso; sem timeout; resultado reconciliável |
| Enviar WhatsApp | aceite da intenção | < 300 ms; entrega assíncrona e idempotente |
| Busca | p95 | < 500 ms dentro do escopo autorizado |

São metas de engenharia para validar, não medições atuais.

### Operação

O repositório não demonstra:

- ambientes separados e promoção de artefato imutável;
- estratégia de branches/releases e rollback;
- migrations com lock/checkpoint;
- métricas RED (rate, errors, duration), logs estruturados e tracing;
- alerta por erro, fila, quota, latência, custo e falha de webhook;
- backup automatizado com retenção e teste de restauração;
- runbook para segredo vazado, tenant comprometido, mensagem duplicada ou migração falha.

`docs/SUPABASE_VPS.md:76-91` registra recomendações de backup/produção, mas não comprova implementação. Antes do beta, executar um restore em ambiente isolado, medir RPO/RTO e registrar evidência. Logs devem carregar `request_id`, `tenant_id` pseudonimizado, ator, operação e resultado, nunca tokens, conteúdo integral de mensagens ou PII desnecessária.

## 13. LGPD e governança técnica

O sistema trata nome, email, telefone, conversas, arquivos, agenda, atividade comercial e conteúdo enviado à IA. Isso exige controles técnicos ao longo de todo o ciclo de vida, não apenas uma política jurídica.

### Diagnóstico

| Capacidade | Estado atual | Lacuna |
|---|---|---|
| Inventário/classificação | Não encontrado | Não há mapa de dado, finalidade, base legal, operador/suboperador ou criticidade |
| Minimização | Parcial | Endpoint agregado e IA processam mais dados do que a ação pode exigir |
| Controle de acesso | Parcial | Tenant presente, mas leitura por módulo é ampla |
| Auditoria | Parcial | `audit_logs` existe, porém nem toda ação relevante é registrada e não há imutabilidade comprovada |
| Retenção | Não encontrado | Mensagens, IA, arquivos e históricos não possuem prazo/job de descarte |
| Direito do titular | Não encontrado | Sem busca, exportação, correção, anonimização e exclusão coordenadas |
| Portabilidade/offboarding | Não encontrado | Sem export completo verificável por tenant e certificado de eliminação |
| Terceiros | Parcial | OpenAI/WhatsApp integrados, sem configuração por tenant de consentimento/retenção demonstrada |
| Criptografia/segredos | Parcial | AES-GCM para segredo WhatsApp; criptografia gerenciada de D1/R2 não verificada |
| Incidente | Não encontrado | Sem playbook, preservação de evidência ou comunicação técnica |

### Controles necessários

1. Catálogo de dados e finalidade por campo/módulo, com owner e prazo de retenção.
2. Serviço de solicitações do titular que localize dados em D1/Postgres, R2, IA, mensagens e backups conforme política.
3. Exclusão/anonimização assíncrona com relatório de conclusão e tratamento de dependências.
4. Auditoria append-only para login, leitura/export sensível, mudanças de permissão, segredo, integração e exclusão.
5. Configuração por organização para IA/WhatsApp, termos, consentimento quando aplicável e opt-out.
6. DPA/suboperadores, residência/transferência internacional e retenção alinhados ao contrato — validação jurídica fora deste relatório.
7. Tenant offboarding: bloquear acesso, exportar, revogar integrações/chaves, aplicar retenção, eliminar e produzir evidência.

O delete atual de documento remove o objeto corrente, mas versões históricas podem permanecer no R2; conversas de IA são arquivadas, não eliminadas. Logo, “excluir na tela” não equivale hoje a eliminação completa.

## 14. Flexibilidade para diferentes segmentos

### Capacidades atuais

- organizações e membership;
- estágios de pipeline configuráveis no banco;
- produtos, metas, tarefas e settings;
- `customFields` JSON apenas nos leads importados (`db/schema.ts:201-228`);
- integrações por organização.

### Limitações

O projeto traz pressupostos fortes de uma operação brasileira única: moeda BRL, locale `pt-BR`, timezone de São Paulo, estágios e papéis codificados, status fixos e dashboards iguais para todos. Não existem definições de campos customizados, tipos/validação, layouts, módulos customizados, associações configuráveis, tags, automações, templates, feature flags, quotas/entitlements ou branding por tenant. `organizations.plan` é um rótulo, não um controle de produto.

### Modelo de extensibilidade recomendado

1. **Metadados por tenant:** `field_definitions`, `layout_definitions`, `pipeline_definitions`, `validation_rules` e `saved_views`, todos versionados.
2. **Campos customizados:** tipos limitados e indexáveis; valores separados/JSONB conforme consulta; validação no servidor; proteção contra nomes reservados.
3. **Feature flags e entitlements:** distinguir liberação técnica, plano comercial, quota e permissão de usuário.
4. **Eventos de domínio:** `lead.created`, `deal.stage_changed`, `task.overdue`; automações consomem eventos via outbox.
5. **Templates por segmento:** presets instaláveis, sem forks de código.
6. **Localização:** timezone, moeda, idioma, calendário e formatação por organização/usuário.

Evitar um “construtor genérico” irrestrito no curto prazo. Começar por campos, layouts, views e automações declarativas cobre mais segmentos com risco controlado.

## 15. Comparação com CRMs de referência

O benchmark usa documentação oficial consultada em 26/08/2026. O objetivo não é copiar todos os produtos, mas identificar capacidades estruturais que reduzem customizações por código.

### Matriz de comparação

| Capacidade | Projeto atual | CRM de referência | Lacuna | Recomendação | Prioridade |
|---|---|---|---|---|---|
| Modelo contatos/empresas/oportunidades | Lead concentra pessoa e empresa como texto; venda é outra tabela (`db/schema.ts:71-117`) | [HubSpot: atividades associadas a contatos, empresas e negócios](https://knowledge.hubspot.com/records/associate-activities-with-records) | Sem entidades/associações canônicas, múltiplos contatos ou merge | Separar Account/Contact/Opportunity e associações sem quebrar o lead atual | P2 |
| Permissões por objeto/ação | Permissões nominais existem, mas leitura do workspace é ampla (`db/permissions.ts:49-57`; `app/api/workspace/route.ts:130-205`) | [Salesforce: permissões de objeto/perfil](https://help.salesforce.com/s/articleView?id=platform.users_profiles_object_perms.htm&language=en_US&type=5); [Dataverse: papéis/privilégios](https://learn.microsoft.com/en-us/power-platform/admin/security-roles-privileges) | Falta enforcement uniforme e escopo de registro | Policy engine deny-by-default + testes matriciais | **P0** |
| Visibilidade por equipe/unidade | Membro vê toda a organização; equipe não é escopo de query (`db/permissions.ts:49-57`) | [Pipedrive: visibilidade e permissões](https://support.pipedrive.com/en/article/visibility-and-permissions-overview); [Dataverse: business units](https://learn.microsoft.com/en-us/power-platform/admin/create-edit-business-units) | Sem own/team/business-unit scope | Hierarquia opcional, equipes e ownership | P1 |
| Pipeline configurável | Estrutura no banco, opções também codificadas na UI (`db/schema.ts:37-49`; `app/lead-base-v2.tsx:146`) | [HubSpot: configurar pipelines](https://knowledge.hubspot.com/object-settings/set-up-and-customize-pipelines) | Fonte de verdade duplicada | Pipeline/metadados servidos pela API | P1 |
| Regras de pipeline | Não há engine declarativa; conversão está fixa na rota (`app/api/workspace/route.ts:623-692`) | [HubSpot: pipeline rules](https://knowledge.hubspot.com/object-settings/set-up-pipeline-rules) | Transições e campos obrigatórios não configuráveis | Regras versionadas e auditáveis | P2 |
| Timeline/atividades | Histórico, atividade e mensagens existem em tabelas separadas (`db/schema.ts:230-239`, `db/schema.ts:404-438`) | [HubSpot: timeline e filtros de atividades](https://knowledge.hubspot.com/records/filter-activities-on-a-record-timeline) | Cobertura parcial e associação inconsistente entre registros | Modelo unificado de atividade com associação, tipo, ACL e retenção | P2 |
| Campos customizados | JSON apenas na importação, sem definição (`db/schema.ts:201-228`) | [Pipedrive: custom fields](https://support.pipedrive.com/en/article/custom-fields); [Salesforce: custom fields](https://help.salesforce.com/s/articleView?id=platform.adding_fields.htm&language=en_US&type=5) | Sem tipo, validação, layout, índice ou governança | Registry de campos e formulários por metadata | P2 |
| Objetos/módulos customizados | Nenhum registry/modelo encontrado (`db/schema.ts:13-438`) | [HubSpot: custom objects](https://knowledge.hubspot.com/object-settings/create-custom-objects); [Salesforce: custom objects](https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_custom_objects.htm) | Segmentos novos exigem alterar código/schema | Fase posterior, sobre plataforma de metadados | P3 |
| Customização de módulos/layouts | Telas e navegação fixas (`app/central-client.tsx:38-46`) | [Zoho CRM: customização de módulos](https://help.zoho.com/portal/en/kb/crm/customize-crm-account/customizing-modules/articles/customize-modules) | Sem layouts/perfis/templates instaláveis | Layouts versionados e presets por segmento | P2 |
| Workflows/automação | Ações manuais; nenhum motor/job encontrado | [HubSpot: workflows](https://knowledge.hubspot.com/workflows/create-workflows); [Salesforce: Flow Builder](https://help.salesforce.com/s/articleView?id=platform.flow.htm&language=en_US&type=5) | Sem gatilhos, condições, ações, retry e histórico | Eventos + outbox + engine declarativa limitada | P2 |
| Automação entre áreas | Atualizações cross-domain estão codificadas nas rotas (`app/api/whatsapp/route.ts:91-109`) | [monday.com: automações entre boards](https://support.monday.com/hc/en-us/articles/360011393900-Cross-board-automations) | Módulos não reagem de forma configurável | Ações cross-domain sobre eventos autorizados | P3 |
| Dashboards e relatórios | Indicadores são calculados no cliente sobre o workspace integral (`app/central-client.tsx:73-79`) | [monday.com: permissões de dashboard](https://support.monday.com/hc/en-us/articles/360015914079-Dashboard-permissions) | Sem dashboards salvos, ACL, catálogo de métricas ou drill-down governado | Dashboards por papel com métricas server-side autorizadas | P2 |
| Auditoria | Logs existem, mas cobertura/imutabilidade são parciais (`db/schema.ts:163-172`; mutações do workspace) | [Salesforce: Setup Audit Trail](https://help.salesforce.com/s/articleView?id=xcloud.shr_set_up_audit_trail.htm&language=en&type=5) | Nem toda ação/admin/leitura sensível é rastreada | Eventos append-only, retenção, export e alertas | P1 |
| Importação/exportação | Importa planilhas até 2.000 linhas e CSV usa propriedades do objeto (`app/api/workspace/route.ts:529-616`; `app/central-client.tsx:85`) | [HubSpot: importar múltiplos objetos](https://knowledge.hubspot.com/import-and-export/import-objects); [HubSpot: exportar registros](https://knowledge.hubspot.com/import-and-export/export-records) | Sem associações multiobjeto, job robusto, export autorizado e mapeamento reutilizável | Staging assíncrono, IDs únicos, templates de mapa e export scoped | P1 |
| Integração de mensageria | Envio síncrono; sem status/webhook robusto (`app/api/whatsapp/route.ts:41-115`) | [HubSpot: webhooks de eventos CRM](https://developers.hubspot.com/docs/api-reference/latest/webhooks/guide) | Duplicação/perda e baixa observabilidade | Outbox, worker, webhook, idempotência, DLQ | P1 |
| API/ecossistema | Rotas internas sem versão/webhook público (`app/api/**`) | A documentação do [HubSpot Webhooks API](https://developers.hubspot.com/docs/api-reference/latest/webhooks/guide) destaca subscriptions de objetos/eventos | Sem contratos externos, scopes ou quotas | API v1, OAuth/scopes, webhooks e portal técnico | P3 |
| Governança SaaS | `plan` é somente texto e não há entitlement/billing (`db/schema.ts:13-20`) | Referências separam permissões, escopos e capacidades contratadas | Empresa pode acessar recursos sem regra comercial técnica | Entitlements e quota por organização | P2 |

### Leitura do benchmark

As referências convergem em quatro fundações: **permissão granular**, **metadados customizáveis**, **automação rastreável** e **visibilidade por escopo**. O Central já tem módulos suficientes para validar o problema de negócio; o melhor investimento não é adicionar mais telas agora, e sim tornar esses módulos seguros e configuráveis.

Em segurança, a classificação de risco deste relatório se alinha às categorias de autorização da [OWASP API Security Top 10 2023](https://owasp.org/API-Security/editions/2023/en/0x11-t10/) e à orientação específica sobre [Broken Object Level Authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/).

## 16. Arquitetura recomendada

### Princípios

1. Manter implantação monolítica no início, mas organizar por domínios.
2. Nenhum repositório aceita tenant opcional; `TenantContext` nasce da sessão/membership, nunca do payload.
3. Autorização precede consulta e serialização; RLS/constraints formam a segunda barreira.
4. Operações externas são assíncronas e idempotentes.
5. APIs devolvem a menor projeção autorizada e paginada.
6. Customização é metadata versionada, não `if` por cliente.
7. Toda mudança de estado relevante gera evento/auditoria com correlação.

### Arquitetura-alvo

```mermaid
flowchart TD
    UI["Web modular: cache, capabilities, i18n"] --> EDGE["API v1: sessão, rate limit, validação"]
    EDGE --> POLICY["TenantContext + Policy/RBAC"]
    POLICY --> DOMAIN["Serviços por domínio + outbox"]
    DOMAIN --> DB["PostgreSQL/Supabase: RLS, FKs, índices"]
    DOMAIN --> QUEUE["Fila/workers: importação, WA, retenção"]
    QUEUE --> EXT["R2 privado + OpenAI + provedores WA"]
    EDGE --> OBS["Logs, métricas, traces e auditoria"]
    QUEUE --> OBS
```

### Organização sugerida

```text
src/
  platform/       auth, tenant-context, policy, validation, errors, observability
  modules/
    leads/        domain, application, infrastructure, http, ui
    pipeline/
    sales/
    calendar/
    documents/
    messaging/
    ai/
    administration/
  shared/         money, time, pagination, events, test-builders
```

Isso é uma direção de refatoração; não exige mover todos os arquivos de uma vez. Cada novo endpoint pode nascer no módulo alvo e o antigo `/api/workspace` virar um facade temporário.

### Isolamento entre empresas

- Supabase Auth/OIDC fornece `user_id` imutável.
- Membership ativo resolve `organization_id`, papel e escopos.
- A API cria `TenantContext { organizationId, userId, membershipId, permissions }` e ignora IDs de organização do corpo.
- Repositórios exigem o contexto e usam queries filtradas.
- PostgreSQL define RLS com `organization_id` e membership, FKs/uniques compostos e funções `SECURITY DEFINER` mínimas/auditadas.
- Service role não é usada em requests comuns; workers recebem escopo limitado.
- Testes executam cada consulta com dois tenants e tentam IDs cruzados.

### Migração sem interrupção

1. Congelar novas tabelas D1 sem entrada no catálogo de migração.
2. Completar o schema Supabase para todos os 29 conjuntos atuais e definir mapeamento/contagens/checksums.
3. Criar autenticação e vincular usuários por convite verificado, sem confiar apenas em email durante a transição.
4. Fazer backfill em staging; reconciliar contagens, totais financeiros, relacionamentos, arquivos e hashes.
5. Introduzir repositórios com feature flag por organização; shadow reads com comparação sem expor resultados.
6. Janela controlada de dual-write somente se idempotência/reconciliação estiverem prontas; caso contrário, breve modo read-only é mais seguro.
7. Migrar tenants piloto, observar, permitir rollback e só então ampliar.
8. Desativar D1 após retenção definida e verificação de restore/auditoria.

Uma reescrita completa elevaria risco e atrasaria correções. O caminho recomendado é uma **estrangulação incremental** do endpoint agregado e da persistência.

## 17. Backlog priorizado

Cada item abaixo é executável e inclui critérios que permitem encerrá-lo objetivamente.

### P0 — bloquear exposição, tomada de conta e falhas conhecidas

| Ação | Objetivo | Arquivos/módulos afetados | Dependências | Risco da mudança | Esforço | Critério de aceite | Testes necessários |
|---|---|---|---|---|---|---|---|
| P0-01 Bootstrap seguro | Eliminar aquisição automática de platform admin | `db/permissions.ts`, `db/runtime.ts`, schema/migração de setup | Decisão do fluxo de implantação e owner inicial | Bloquear instalação nova se configurado incorretamente | Médio | Apenas identidade allowlisted/token one-shot cria o primeiro admin; operação é atômica e não repetível | Concorrência com dois usuários; token inválido/expirado; instalação já iniciada |
| P0-02 Autorização de leitura | Aplicar permissão por módulo e campo | `db/permissions.ts`, `/api/workspace`, novos endpoints, UI | Matriz de papéis aprovada | Telas podem perder dados antes implicitamente visíveis | Médio | Usuário sem permissão não recebe campo/contagem/registro em lista, busca, exportação ou IA | Matriz papel × ação × tenant; IDs cruzados; snapshots de resposta |
| P0-03 Upload seguro | Impedir XSS/malware e MIME spoofing | `/api/documents`, R2, UI de documentos | Scanner/quarentena ou estratégia attachment | Compatibilidade de preview | Médio | Conteúdo real validado; arquivo privado; `nosniff`; HTML disfarçado nunca executa na origem do CRM | MIME/extensão divergentes; polyglot; arquivo grande/zip bomb; autorização de download |
| P0-04 Dependências | Remover vulnerabilidades altas atingíveis | `package.json`, lockfile, importação XLSX, build Vinext | Compatibilidade de versões/biblioteca | Regressão de build/parsing | Médio | `npm audit --omit=dev` sem alta/crítica ou exceção formal com mitigação/prazo | Build, importações válidas/maliciosas, smoke E2E |
| P0-05 SSRF/Evolution | Restringir destino de requisições server-side | `/api/whatsapp`, config admin/rede | Lista de provedores e egress disponíveis | Bloquear integração custom válida | Médio | Somente hosts aprovados; IPs privados/metadata/IPv6/DNS rebinding/redirect bloqueados | Suite SSRF com DNS controlado, redirects e IPs especiais |
| P0-06 Gate confiável | Deixar main verde e protegida | `tests/**`, workflow CI | Runner e regras de branch | Ajustes iniciais no fluxo de entrega | Médio | 100% dos testes passam e PR não mescla com gate falho | Executar CI em mudança segura e regressão intencional |

### P1 — fundações SaaS, integridade e operação

| Ação | Objetivo | Arquivos/módulos afetados | Dependências | Risco da mudança | Esforço | Critério de aceite | Testes necessários |
|---|---|---|---|---|---|---|---|
| P1-01 TenantContext/RBAC | Centralizar tenant e política deny-by-default | auth, permissions, todas as APIs/repositórios | P0-02 e matriz de papéis | Regressão ampla de acesso | Grande | Nenhuma consulta de domínio executa sem contexto; policy única na API/IA/export | Integração com duas empresas e property-based IDs |
| P1-02 Supabase completo | Completar schema, RLS e plano de migração | `supabase/migrations`, `db/schema.ts`, repositórios | Inventário/catálogo de dados | Cutover e inconsistência | Grande | 100% das tabelas/campos/arquivos mapeados; contagens/checksums reconciliados | Migração de snapshot anonimizado; RLS; rollback ensaiado |
| P1-03 Integridade transacional | Evitar estados parciais locais | importação, pipeline, documentos, exclusões | Repositórios e banco alvo | Locks/deadlocks | Grande | Invariantes em DB; falha injetada não deixa órfão/duplicata | Fault injection, concorrência e retries |
| P1-04 APIs modulares/paginadas | Substituir workspace integral | rotas e `central-client` | Contratos e camada de cache | Transição com dois formatos | Grande | Principais listas paginadas; payload medido; facade antiga sem novos consumidores | Contrato, cursor, autorização e E2E |
| P1-05 Mensageria assíncrona | Tornar WhatsApp rastreável/idempotente | WhatsApp, outbox, worker, webhooks | Fila e validação de assinatura | Duplicação durante migração | Grande | Uma intenção gera no máximo um envio lógico; status reconciliado; DLQ operável | Retry, timeout, webhook duplicado/fora de ordem e provedor indisponível |
| P1-06 Importação assíncrona | Processar lotes com segurança | importação, staging, jobs e UI | Fila, validação e idempotência | Mudança de UX | Grande | Progresso/checkpoint; cancelamento; relatório por linha; retomada sem duplicar | 2.000+ linhas, formatos inválidos, falha no meio e retry |
| P1-07 Observabilidade/SRE | Detectar e recuperar incidentes | plataforma, rotas, workers e deploy | Provedor de telemetria | Exposição de PII em logs | Grande | Dashboards/alertas/SLO; IDs de correlação; logs redigidos; runbooks exercitados | Falhas sintéticas, alerta e tabletop |
| P1-08 Backup/restore | Provar recuperação e offboarding | banco, R2, secrets, runbooks | Infra e política de retenção | Restore incompleto | Grande | RPO/RTO definidos e restore integral trimestral documentado | Restore isolado, hashes/contagens e acesso pós-restore |
| P1-09 Validação/limites | Uniformizar entrada, erro, rate e quotas | todas as APIs | Schemas e storage de rate limit | Falsos positivos | Médio | Schemas, limites, `413/422/429`, erro público sem detalhe interno | Fuzz, payload grande, concorrência e bypass por tenant/IP |
| P1-10 Auth de produção | Implantar ciclo completo de identidade | auth, memberships, convites e UI | Supabase/OIDC e migração de usuários | Lockout/conta duplicada | Grande | Convite, MFA admin, suspensão e revogação funcionam com ID imutável | E2E de sessão, convite, reset, MFA, membership removido |
| P1-11 LGPD básico | Implantar retenção, export/delete e auditoria | todos os stores e integrações | Catálogo jurídico/técnico | Eliminação indevida | Grande | Política por classe; DSR rastreável; tenant offboarding sem resíduos não justificados | Busca/export/delete, legal hold, R2/IA/backup |

### P2 — qualidade, escala e competitividade

| Ação | Objetivo | Arquivos/módulos afetados | Dependências | Risco da mudança | Esforço | Critério de aceite | Testes necessários |
|---|---|---|---|---|---|---|---|
| P2-01 Metadados customizados | Campos, layouts e views por tenant | schema, formulários, busca, import/export | DB alvo e autorização | Consultas lentas/schema ilimitado | Grande | Tipos/validação/ACL/versionamento; campos disponíveis em import/export | Migração, índices, permissões e compatibilidade |
| P2-02 Pipeline canônico | Remover estágios/status hardcoded | pipeline, frontend e relatórios | Metadados | Quebrar relatórios salvos | Médio | Toda UI usa definições da API; transições auditadas | Alterar/reordenar/desativar etapa com dados existentes |
| P2-03 Performance | Índices, cache e consultas agregadas | repositórios, dashboard, IA | Telemetria e APIs paginadas | Cache obsoleto | Médio | Metas de p95/payload atingidas em dataset representativo | Carga, invalidation e concorrência |
| P2-04 Acessibilidade | Alcançar WCAG 2.2 AA nos fluxos principais | componentes/modal/tabelas/CSS | Design system | Mudança visual | Médio | Teclado, foco, nomes acessíveis, contraste e reduced motion conformes | axe + testes manuais teclado/leitor |
| P2-05 Governança de IA | Minimizar conteúdo e controlar uso/custo | IA, settings, auditoria | RBAC, catálogo e contratos | Reduzir respostas úteis | Médio | Opt-in/out por tenant, filtros de campo, retenção e custo visíveis | Autorização diferencial, PII e prompt injection |
| P2-06 Entitlements/quotas | Separar plano, recurso, permissão e consumo | organizações, billing/settings e policies | Modelo comercial | Bloqueio incorreto de cliente | Grande | Decisão reproduzível/auditada; grace period; quotas atômicas | Plano alterado, concorrência e limites |
| P2-07 Qualidade contínua | Elevar testes comportamentais e documentação | testes, ADR/OpenAPI/runbooks | CI | Custo inicial | Médio | OpenAPI/ADRs atualizados; cenários críticos no gate | Contract diff e mutation tests seletivos |

### P3 — plataforma e diferenciais futuros

| Ação | Objetivo | Arquivos/módulos afetados | Dependências | Risco da mudança | Esforço | Critério de aceite | Testes necessários |
|---|---|---|---|---|---|---|---|
| P3-01 Automação declarativa | Gatilhos, condições e ações auditáveis | eventos, outbox, editor e workers | P1-05 e P2-01 | Loops/ações em massa | Grande | Limites, simulação, versão, retry e histórico por execução | Loop detection, idempotência, rollback lógico |
| P3-02 API/ecossistema | Integrações externas seguras | API v1, OAuth, webhooks e portal | Contratos/quotas/observabilidade | Abuso e compatibilidade pública | Grande | Scopes, versionamento, assinatura, replay protection e SLA | Contract, rate, assinatura, rotação e compatibilidade |
| P3-03 Módulos customizados | Adaptar domínios sem fork | metadata, storage, UI e reporting | Campos/layouts maduros | Complexidade de plataforma | Grande | Limites claros, ACL, associações e ciclo de vida versionado | Isolamento, migração e desempenho |
| P3-04 Analytics avançado | Dashboards e previsões por papel | eventos/warehouse/BI | Dados confiáveis e governança | Métrica divergente/PII | Grande | Catálogo de métricas, lineage, ACL e atualização definida | Reconciliação, autorização e qualidade de dados |

## 18. Roadmap de evolução

### Primeiros 30 dias — tornar o beta tecnicamente defensável

1. Congelar onboarding real e documentar owner de segurança.
2. Executar P0-01 a P0-06: bootstrap, leitura por módulo, uploads, dependências, SSRF e CI verde.
3. Aprovar matriz de papéis/campos e construir testes com dois tenants.
4. Instrumentar request IDs, erros, latência e volume sem PII.
5. Inventariar todas as tabelas/R2/terceiros e definir RPO/RTO/retention iniciais.
6. Rodar teste de restore e threat modeling dos fluxos auth, documentos, importação e WhatsApp.

**Gate de saída:** zero vulnerabilidade P0 aberta; CI verde; nenhum teste cross-tenant falha; upload malicioso não executa; restore básico provado. Isso permite apenas **beta privado controlado**, não disponibilidade geral.

### De 31 a 60 dias — fundações multiempresa

1. Implantar `TenantContext`, policy engine e APIs modulares iniciais.
2. Completar schema Supabase/RLS para todos os módulos e executar migração em staging.
3. Entregar auth/convites/MFA para administradores.
4. Introduzir outbox/fila no WhatsApp e na importação.
5. Criar paginação/cursor para leads, vendas, tarefas, calendário e documentos.
6. Definir SLOs, alertas e runbooks; realizar fault injection controlada.

**Gate de saída:** tenant piloto migrado/reconciliado; RLS testada; mensageria idempotente; p95 e payload medidos; rollback ensaiado.

### De 61 a 90 dias — robustez e customização inicial

1. Migrar tenants piloto em ondas, observando erros/custo/performance.
2. Implantar campos customizados, layouts/views e pipeline canônico.
3. Entregar DSR/retention/offboarding e trilha de auditoria ampliada.
4. Corrigir acessibilidade dos fluxos críticos e modularizar os maiores componentes.
5. Implantar entitlements/quotas e governança de IA.
6. Executar teste de carga, pentest independente e restore completo antes de ampliar vendas.

**Gate de saída:** critérios de produção documentados e aprovados, pentest sem alta/crítica pendente, restore dentro do RTO e jornadas principais dentro das metas.

### Evolução posterior

- engine declarativa de automações;
- API pública/OAuth/webhooks;
- templates por segmento e marketplace controlado;
- módulos customizados após amadurecer metadados;
- analytics/forecasting com catálogo de métricas;
- SSO/SAML/SCIM para clientes enterprise;
- isolamento dedicado/regional como opção comercial, se demanda e risco justificarem.

## 19. Conclusão e próximos passos

### Respostas objetivas

1. **Qual é o nível técnico atual?** Protótipo/alpha funcional, com boa visão de produto e fundações ainda insuficientes para produção SaaS; maturidade global estimada em 4,2/10.
2. **Melhores qualidades?** Cobertura de módulos, interface responsiva, conceito de organização disseminado, mutações majoritariamente tenant-scoped, Drizzle parametrizado, segredo WhatsApp criptografado e direção futura de RLS.
3. **O que pode causar invasão, perda ou vazamento?** Bootstrap do primeiro admin, leitura agregada sem permissão por módulo, upload/MIME inseguro, SSRF parcial, dependências altas, ausência de transações/idempotência e restore não comprovado.
4. **Já está preparado para multi-tenancy?** Parcialmente no modelo mental, não com garantia de produção. Falta defesa no banco, autorização granular e teste sistemático de isolamento.
5. **Mudanças indispensáveis antes de clientes reais?** Todo P0, isolamento automatizado, CI verde, auth adequado ao ambiente, integridade dos fluxos críticos e backup/restore provado.
6. **O que manter/refatorar?** Manter UX, React/TypeScript, conceitos e componentes úteis; refatorar endpoint agregado, estado/polling, policies e serviços; substituir bootstrap e persistência sem invariantes de modo incremental.
7. **O que falta para competir?** Campos/layouts/views customizados, escopo de visibilidade, automações, dashboards com ACL, API/webhooks, governança, entitlements e operação confiável.
8. **Ordem de implementação?** P0 segurança → P1 tenancy/dados/operação → P2 customização/qualidade/escala → P3 plataforma/ecossistema.
9. **Qual arquitetura transforma o projeto em plataforma multiuso?** Monólito modular, PostgreSQL/Supabase com RLS, `TenantContext` e policy engine, APIs paginadas, outbox/workers e metadados versionados.
10. **Próximos três passos concretos?** Corrigir bootstrap/autorização; criar a suite de isolamento + CI; fechar o desenho completo Supabase/migração e provar restore.

### Recomendação final

O Central tem valor suficiente para ser evoluído, e não há justificativa para descartá-lo. A prioridade deve mudar de “mais módulos” para **confiança nas fundações**. Com o P0 concluído, um beta privado pequeno e monitorado pode produzir dados reais de uso. A expansão comercial só deve ocorrer após provar isolamento, autorização, consistência, recuperação e operação sob carga.

### Próximas três ações imediatas

1. Abrir uma sprint de segurança para P0-01/P0-02/P0-03, com matriz de permissão aprovada pelo responsável do produto.
2. Criar no CI um ambiente efêmero com Tenant A/B e bloquear merge diante de qualquer acesso cruzado ou teste atual falho.
3. Produzir a matriz de migração D1 → Supabase para todas as tabelas/objetos R2, fazer um dry-run com checksum e executar um restore documentado antes de decidir a data do beta.

---

### Notas de confiança e limitações

- As conclusões **confirmadas** derivam do commit indicado e dos comandos registrados neste documento.
- Nenhuma exploração destrutiva, acesso a dados reais, envio de WhatsApp, upload em infraestrutura real ou alteração de configuração externa foi executada.
- Findings de dependências refletem o banco de advisories disponível em 26/08/2026 e devem ser reavaliados continuamente.
- Controles administrados fora do repositório foram marcados como não verificados; devem ser validados com evidência de configuração e exercício, não apenas declaração.
