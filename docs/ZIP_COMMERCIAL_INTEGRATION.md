# Integração seletiva do ZIP — primeira entrega

Data: 2026-08-31. Status: núcleo de negociações integrado e testado; **não é a implementação integral de todo o ZIP ou do roadmap SaaS**.

## Base e preservação

- Site antes desta entrega: `7f39f93eecc2daf6f3fc1a5b45355b72f68bf130`.
- GitHub: PR #4, `feat/command-center-v1`, cabeça `0015163a95eeee008b41d34cf82f8cb948175f03`, ainda aberto. Esta entrega deve ser revisada sobre essa branch, não diretamente sobre uma `main` sem autenticação.
- ZIP analisado isoladamente: `p0/fundacao-segura`, referência `5379874b4dc206e18ef0df4419958ea2556589f9`.
- Ambos os worktrees estavam limpos antes das alterações. As diferenças preexistentes de hosting, exemplos de ambiente e documentação de autenticação não foram copiadas sobre o GitHub. A melhoria existente no GitHub de gerar senhas aleatórias para testes foi preservada.
- Não foram substituídos login mestre, login empresarial, bootstrap, painel global, recuperação, seleção de empresa, permissões existentes, frontend principal ou dependências.
- Não foram importados o runtime, autenticação, polling ou pacote de dependências antigos do ZIP.

## Antes e depois

| Área | Base preservada | Incremento |
| --- | --- | --- |
| Entrada | Login próprio e painel mestre | Sem alteração nas telas/credenciais |
| Home | Central de comando atual | Card e menu “Negociações” |
| Comercial existente | Leads, Pipeline e Vendas atuais | Permanecem com os mesmos dados |
| Novas negociações | Ausente | Funis múltiplos, etapas, Kanban, histórico |
| Valores novos | — | Inteiros em unidades menores e moeda explícita |
| Leitura nova | — | APIs próprias, cursor e agregações SQL |
| Exportações atuais | Células apenas entre aspas | Neutralização de Formula Injection |

Não houve captura visual desktop/mobile nesta entrega. Foram realizados testes de renderização HTML de formulários e estados iniciais; isso **não substitui** teste de interação no navegador ou avaliação visual de responsividade.

## Como usar

1. Entre com seu login atual e selecione a empresa.
2. Abra **Comercial → Negociações**, pelo menu ou pelo card da home.
3. Um administrador com `pipeline:write` e `settings:write` pode criar um funil a partir de um dos seis modelos.
4. Em “Configurar etapas”, crie/edite nome, cor, probabilidade, prazo e campos obrigatórios. Reordene por arrastar ou pelas setas.
5. Crie negociações com responsável, valor, moeda, origem e data prevista. Mova pelo seletor ou arraste o card.
6. Ganho/perda dependem de `outcome`; perda exige motivo da própria empresa. O histórico registra criação e transições.
7. Arquivamento exige confirmação; etapa ocupada exige destino. Movimentos para etapas finais alteram explicitamente o resultado das negociações.

Os totais do Kanban são calculados para todo o funil, mesmo quando só a primeira página de cards está carregada. O botão “Carregar mais” percorre páginas de 50 registros. Moedas diferentes são exibidas separadamente.

## Arquitetura

O sistema permanece um monólito modular React/TypeScript/Vinext/Drizzle com Workers/D1/R2 e perfil VPS existente.

- `app/negotiations/`: apresentação, formulários, contratos e cliente HTTP. Carregamento do código sob demanda via `React.lazy`.
- `app/api/v1/pipelines/route.ts` e `opportunities/route.ts`: transporte e ações públicas.
- `lib/commercial/http.ts`: sessão existente, tenant, CSRF, rate limit, payload limitado e erros públicos.
- `lib/commercial/context.ts`: contexto obrigatório e transação D1 com guarda de revisão.
- `lib/commercial/pipelines.ts` e `deals.ts`: regras, consultas tenant-scoped e gravações atômicas.
- `db/pipeline.ts`, `db/money.ts`: regras puras e modelos aproveitados do ZIP.
- `db/schema-commercial.ts`: entidades comerciais aditivas.
- `lib/security/csv.ts`: escape de CSV usado nas três exportações atuais.

O contexto comercial recebe `organizationId`, estado da organização, membership, membro da equipe e capabilities da autorização existente. Ele não aceita um tenant arbitrário vindo do JSON. Não é uma migração geral da identidade de usuário para UUID nem uma nova implementação de autenticação.

### Contratos e limites

| Endpoint | Leitura | Mutação |
| --- | --- | --- |
| `/api/v1/pipelines` | `pipeline:read`, projeções de funis/etapas/equipe autorizada | `settings:write` + `pipeline:write`; arquivo de etapa também exige leitura comercial |
| `/api/v1/opportunities` | `commercial:read` + `pipeline:read`; lista, resumo e histórico | Criar/editar: escrita comercial; mover: escrita de pipeline + leitura comercial |

- Tenant é resolvido pela sessão/membership. No modo senha, adulterar o header não troca a organização ativa.
- Limite real de JSON: 32 KiB. GET: 180 requisições/minuto; outras: 60/minuto por empresa/membership/método.
- Lista: cursor de ID descendente, padrão 50 e máximo 100. Filtro por pipeline e resultado, sem ordenação SQL arbitrária.
- Histórico: até 100 atividades recentes; consulta de atrasos: até 10 itens.
- Configuração: até 25 funis e 50 etapas por funil. Arquivamento ocupado: até 500 negociações; volumes maiores devem ser movidos em lotes antes.
- POST de negociação exige `Idempotency-Key`; retry com mesma chave e payload devolve o mesmo registro. Payload diferente resulta em 409.
- Edição/movimento exigem revisão (`version`). 409 indica conflito e necessidade de atualização, não sucesso silencioso.
- Respostas privadas `no-store`; cliente com cancelamento e timeout de 25s, revalidação após mutação, sem polling integral.
- Erros: 400 validação, 401 sessão, 403 permissão/origem, 404 vínculo inacessível, 409 concorrência/integridade, 413 tamanho, 415 conteúdo, 429 limite, 500 genérico com identificador do incidente.

## Correções em relação ao ZIP

1. Serviços e endpoints negam operações sem capabilities. Configurar estrutura não é autorizado apenas por poder movimentar cards.
2. Criação, histórico, atividades, auditoria e guarda de idempotência são gravados no mesmo `batch` transacional.
3. Arquivar uma etapa ocupada atualiza resultado, probabilidade, encerramento, motivo, histórico e auditoria na mesma transação.
4. A guarda de revisão aborta a transação inteira em concorrência. Todas as gravações de negociações invalidam a revisão do funil, protegendo também o snapshot usado no arquivamento.
5. FK composta inclui organização, pipeline e etapa; impede vincular uma etapa de outro funil, inclusive da mesma empresa.
6. Não há transação que deixe uma negociação criada sem seu histórico após falha intermediária.
7. Valores não numéricos/fora do intervalo são rejeitados; as moedas não são somadas entre si.
8. A migration nova foi gerada e registrada no journal. O backfill não registrado do ZIP **não foi executado**.

## Migration e implantação

Nova migration: `drizzle/0013_bitter_moon_knight.sql`, com snapshot e journal gerados por `npm run db:generate`.

Ela cria 13 tabelas: `pipelines`, `pipeline_stage_definitions`, `deals`, `deal_stage_history`, `activities`, `lost_reasons`, `accounts`, `contacts`, `deal_contacts`, `identity_keys`, `migration_map`, `idempotency_keys`, `commercial_commands`.

É somente schema aditivo: não altera tabelas existentes, não copia leads e não remove dados. `accounts`/`contacts`/identidades são fundação, ainda sem cadastros completos nesta interface.

Sites: publicação pelo fluxo existente, aplicando migrations versionadas e o mesmo artefato validado. Sem mudança de secrets ou permissões externas.

VPS: preserve o procedimento de backup de `DEPLOY_VPS.md`, instale com Node `>=22.23.2 <23`, execute `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm audit --omit=dev --audit-level=high`; aplique `npm run db:migrate:vps` no banco configurado antes de iniciar a nova imagem. Não copie um banco de testes por cima do banco real.

Rollback de aplicação: volte para a imagem/versão anterior, mantendo as novas tabelas e os dados intactos. Não execute DROP nem restaure backup por cima de gravações novas sem uma reconciliação explícita.

## Validação

| Verificação | Baseline | Após integração |
| --- | --- | --- |
| Instalação | Aprovada após recuperar headers nativos do ambiente | Dependências/lockfile preservados |
| ESLint | Aprovado | Aprovado |
| TypeScript | Aprovado | Aprovado |
| Build e contrato Worker | Aprovados | Aprovados |
| Suíte | 18/18 | 53/53 |
| Audit de produção | Zero vulnerabilidades | Zero vulnerabilidades |
| Migration/FKs | Suíte existente | Aplicação repetida, journal, FKs e preservação do legado testados |

Testes novos verificam isolamento A/B, adulteração de tenant, permissão ausente, vendedor vs administrador, contexto suspenso, lista/resumo/histórico, criação idempotente, chave conflitante, falha injetada e rollback, concorrência, arquivamento ocupado, motivos de perda, probabilidade histórica, paginação, reordenação, CSV e renderização dos formulários. O teste HTTP usa o servidor construído e mantém os fluxos reais de bootstrap, login mestre/empresa, convites, troca de empresa, suspensão, reset e logout.

Ambiente local: Node 24.19.0 fornecido pelo ambiente de trabalho; o requisito do projeto e CI permanece Node 22.23.2. Esta execução não equivale a comprovar o job remoto/contêiner; consultar o CI do PR antes do merge.

Não há benchmark de latência/p95, carga ou Lighthouse antes/depois. Evidência estrutural: o novo módulo usa seus próprios endpoints e chunk JS, não solicita o workspace agregado nem reintroduz o polling de 12s. Os principais módulos antigos continuam usando suas APIs existentes.

## Pendências e limites explícitos

- Migração real de leads/importados para contatos/empresas/negociações: requer rotina separada com dry-run, reconciliação de quantidade/valores, deduplicação e validação antes de ativar. Não executar o SQL de backfill do ZIP diretamente.
- O novo módulo não alimenta ainda os indicadores antigos da home, a busca global, WhatsApp, IA ou relatórios existentes. Os números de cada modelo permanecem separados para evitar dupla contagem.
- Ganhar uma negociação não gera venda financeira automaticamente. Não há job/outbox de integração financeira nesta etapa.
- Administração de motivos de perda, vínculo completo de contato/empresa/produto, follow-up por negociação e campos customizados ainda pendentes.
- Não há RLS no SQLite/D1; isolamento combina sessão, autorização, filtros e FKs. Os testes novos não são prova de todas as APIs legadas.
- O rate limit é aplicado por API, não há fila para operações grandes. A guarda por revisão de funil é conservadora e pode causar 409 em gravações simultâneas em negociações diferentes.
- Registros de idempotência/auditoria precisam de política de retenção; não há poda automática adicionada.
- Probabilidade é snapshot na negociação: editar a etapa não reescreve valores históricos silenciosamente.
- Teste visual/interativo desktop/mobile, carga em D1 remoto e ensaio operacional de backup/restore continuam pendentes.
- O CI existente inclui auditoria, SBOM e Gitleaks. Não foi executado um Gitleaks local, pois o binário não estava instalado.

Próxima fase sugerida: validar os fluxos com a equipe em desktop/mobile e preparar uma conversão assistida do Pipeline atual, sem eliminar o legado antes da reconciliação.
