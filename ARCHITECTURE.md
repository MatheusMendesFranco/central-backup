# Arquitetura do Central CRM

## Visão atual

O produto continua um monólito modular Next.js/Vinext. A interface e as rotas
usam um contexto de organização derivado da identidade autenticada; o cliente
nunca concede acesso enviando livremente um `organization_id`.

```mermaid
flowchart TD
  UI["Web CRM"] --> API["Rotas e validação"]
  API --> AUTH["Sessão + TenantContext + RBAC"]
  AUTH --> DB["Drizzle / binding D1"]
  API --> FILES["Binding privado de objetos"]
  API --> EXT["OpenAI e WhatsApp allowlisted"]
```

O contrato de persistência permanece compatível com bindings D1/R2. Em Sites,
os bindings são fornecidos pela plataforma. Na VPS, o adaptador em
`server/vps-runtime.mjs` implementa o mesmo contrato sobre SQLite e volume de
arquivos. Isso preserva o código de domínio e mantém reversível o próximo
cutover.

## Identidade

| Ambiente | Autenticação | Persistência de sessão |
| --- | --- | --- |
| ChatGPT Sites | SIWC/headers do dispatcher | Plataforma |
| VPS | E-mail e senha | Hash do token em `user_sessions` |

Em `CENTRAL_AUTH_MODE=password`, headers `oai-authenticated-*` não são aceitos
como identidade. O proxy também os remove antes de encaminhar a requisição.

## Isolamento multiempresa

1. A sessão produz uma identidade.
2. `authorizeWorkspace` carrega memberships ativas dessa identidade.
3. `selectTenant` rejeita explicitamente um tenant fora da lista permitida.
4. A policy cruza papel, permissões declaradas e ação solicitada.
5. Cada consulta usa o `organizationId` autorizado.
6. A resposta inclui somente módulos e campos permitidos.

O superadministrador é criado apenas pelo setup inicial. Administradores de um
cliente não podem conceder `organizations:write` nem promover outro usuário a
superadministrador.

## Decisão de persistência

### Escolha desta entrega

Para uma primeira VPS de baixo volume e apenas uma réplica, foi adotado SQLite
em WAL + volume local. A escolha permite imagem autocontida, migrations
automáticas, backup consistente e rollback simples, sem simular o Wrangler como
servidor de produção.

### Limite explícito

SQLite/volume local não é a arquitetura final para alta disponibilidade,
escrita concorrente intensa ou múltiplas réplicas. Não escale horizontalmente
esse perfil compartilhando o arquivo por NFS.

### Alvo recomendado

Antes de disponibilidade geral ou múltiplas réplicas, migrar para
PostgreSQL/Supabase com RLS e storage S3-compatible. O plano deve completar o
catálogo atual, provar RLS com Tenant A/B, reconciliar contagens e hashes de
objetos, ensaiar rollback e só então fazer cutover. A migration Supabase
existente é preparação, não autorização para aplicar em produção.

## Migrations

- `db/schema.ts` é a fonte do schema.
- `drizzle/*.sql` e `drizzle/meta/**` são imutáveis após aplicação.
- A VPS registra filename e SHA-256 em `_central_migrations`.
- Uma alteração de checksum interrompe o startup.
- Migrations são executadas em transação antes de abrir a porta HTTP.

## Próximas extrações incrementais

1. separar o endpoint agregado do workspace em APIs paginadas por domínio;
2. criar outbox/idempotência para WhatsApp e importações;
3. portar repositórios para PostgreSQL mantendo `TenantContext` obrigatório;
4. adicionar fila, métricas e tracing externos;
5. implementar retenção, exportação e exclusão LGPD por classe de dado.
