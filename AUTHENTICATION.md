# Autenticação, autorização e multiempresa

## Fluxo de acesso

1. A rota `/` exige uma sessão válida e envia visitantes anônimos para `/login`.
2. O login valida sempre uma mensagem genérica, aplica rate limit e bloqueio
   progressivo e cria um cookie `HttpOnly`, `SameSite=Lax` e `Secure` em produção.
3. Senhas temporárias são direcionadas obrigatoriamente para `/change-password`.
4. Usuários de uma empresa entram no CRM; usuários de várias empresas passam por
   `/select-organization`; contas sem empresa ativa veem `/access-unavailable`.
5. O administrador mestre entra em `/admin`, separado dos dados operacionais dos tenants.

O tenant ativo fica em `user_sessions.active_organization_id`. O cabeçalho
`x-central-organization-id` continua aceito apenas para compatibilidade externa,
mas no modo de senha não determina autorização nem altera o tenant da sessão.

## Papéis

- `Super administrador`: governa a plataforma Nexus e o painel global.
- `Administrador`: administra usuários, configurações e funções da própria empresa.
- `Gestor`, `Vendedor`, `Operador` e `Visualizador`: perfis extensíveis definidos
  por capabilities; toda permissão é conferida novamente pelo backend.

As tabelas `organization_roles` e `role_permission_assignments` permitem evoluir
os perfis sem misturar papéis entre organizações. Os perfis do sistema permanecem
em código para garantir comportamento deny-by-default durante a transição.

## Bootstrap mestre

Não existe credencial fixa no repositório. Configure secrets fora do Git:

```bash
NEXUS_MASTER_EMAIL=administrador@exemplo.com
NEXUS_MASTER_NAME="Administrador Nexus"
NEXUS_MASTER_BOOTSTRAP_TOKEN=
NEXUS_MASTER_INITIAL_PASSWORD=
```

Na VPS, prefira:

```bash
npm run bootstrap:admin
```

Se a senha inicial estiver vazia, o comando gera uma credencial forte e a mostra
uma única vez. O processo grava somente bcrypt, cria `platform_setup` de forma
atômica, marca a troca obrigatória e recusa qualquer segunda execução.

No Sites, os mesmos secrets permitem o bootstrap protegido pelo primeiro login
ou pelo endpoint `/setup` com o token. Depois da primeira troca, remova a senha e
o token do ambiente.

## Sessões

- token aleatório de 256 bits; somente SHA-256 é armazenado;
- 12 horas por padrão ou 30 dias com “Lembrar de mim”;
- expiração por inatividade de 2 horas ou 7 dias para sessão lembrada;
- revogação persistente e versão vinculada à senha;
- logout real no backend;
- troca ou recuperação revoga todas as sessões anteriores;
- suspensão de empresa ou usuário revoga sessões relacionadas.

## Recuperação de senha

`POST /api/auth/forgot-password` sempre responde de forma genérica. O token tem
256 bits, validade de 30 minutos, uso único e fica somente como hash no banco.
Configure `CENTRAL_PASSWORD_RESET_WEBHOOK_URL` com um endpoint HTTPS de automação
ou e-mail. Ele receberá o endereço de redefinição; o token não vai para logs.

`POST /api/auth/reset-password` consome o token, grava novo bcrypt, incrementa a
versão da senha, revoga sessões e registra a conclusão na auditoria.

## Suporte temporário da Nexus

O mestre não recebe acesso automático aos dados das empresas. Um administrador
do tenant precisa criar uma autorização em Administração > Suporte da Nexus,
informando motivo e duração entre 1 e 24 horas.

Durante o acesso:

- o CRM mostra um banner com motivo e expiração;
- todas as operações usam o tenant autorizado;
- início, uso e revogação ficam auditados;
- autorização expirada ou revogada bloqueia imediatamente novas requisições.

## Migrations 0011 e 0012

`drizzle/0011_material_reaper.sql` é aditiva. Ela cria recuperação, papéis e
autorizações temporárias e acrescenta campos de sessão, bloqueio, auditoria e
estado de empresa. Como medida de segurança, contas existentes também recebem
a exigência de troca de senha após a migração. `0012_parallel_human_torch.sql` acrescenta as
chaves estrangeiras das novas estruturas, copiando os registros antes de trocar
as tabelas. Não há exclusão ou sobrescrita de dados.

Rollback de código pode manter as novas colunas e tabelas. Se for indispensável
remover o schema, faça backup, pare a aplicação e execute um procedimento
específico validado em cópia; não improvise down migration em produção.

## Validação local

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm audit --omit=dev --audit-level=high
```

A suíte HTTP cobre bootstrap único, login válido e inválido, troca temporária,
logout, revogação, recuperação, rate limit, múltiplos tenants, seleção de empresa,
empresa e usuário suspensos, RBAC, painel Nexus, IDOR/BOLA, acesso temporário e auditoria.
