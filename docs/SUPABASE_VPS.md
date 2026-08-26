# Migração do Central CRM para Supabase em VPS

O CRM já trabalha com `organization_id` em todos os registros operacionais. Isso permite trocar o banco atual por PostgreSQL/Supabase sem mudar o princípio de segurança: cada consulta precisa pertencer a uma empresa autorizada.

## Arquitetura recomendada

| Camada | Responsabilidade |
| --- | --- |
| Supabase Auth | Login, recuperação de senha, convite e sessão |
| PostgreSQL | Dados do CRM e relacionamentos |
| Row Level Security (RLS) | Isolamento obrigatório por empresa, inclusive fora da interface |
| Storage | Documentos separados pelo prefixo da organização |
| API do Central | Regras comerciais, envio ao WhatsApp e operações com `service_role` |
| Cofre de segredos | Chaves do WhatsApp criptografadas, nunca entregues ao navegador |

O arquivo `supabase/migrations/202608260001_multi_tenant_crm.sql` cria o núcleo: organizações, membros, papéis, funil, leads, importação, vendas, tarefas, metas, WhatsApp, atividades e auditoria. As políticas RLS bloqueiam qualquer linha cuja organização não pertença ao usuário autenticado.

## Preparação da VPS

Recomendação mínima para produção inicial:

- Ubuntu LTS atualizado, 4 vCPU, 8 GB de RAM e SSD com folga para banco, logs e backups.
- Docker Engine e Compose; use a distribuição self-hosted oficial do Supabase e fixe uma versão, sem imagens `latest`.
- Domínios separados para API/Auth e painel interno, protegidos por TLS no reverse proxy.
- SMTP transacional configurado para convites e recuperação de senha.
- Firewall liberando apenas SSH restrito, HTTP e HTTPS; PostgreSQL não deve ficar público.
- Volumes persistentes, monitoramento de espaço e rotação de logs.

## Segredos obrigatórios

Gere valores independentes e longos para JWT, banco, painel, `service_role` e criptografia do Central. Não reutilize senhas. O `CENTRAL_SECRETS_MASTER_KEY` deve ter pelo menos 32 caracteres aleatórios e ficar apenas no ambiente do servidor.

As credenciais do WhatsApp ficam em `private.whatsapp_credentials`. O schema `private` não é concedido a `anon` ou `authenticated`; somente o backend com `service_role` acessa os bytes criptografados. A chave mestra não deve ser armazenada no mesmo banco.

## Sequência de implantação

1. Suba o Supabase em uma rede privada e confirme saúde de Postgres, Auth, REST, Realtime e Storage.
2. Configure URL pública, JWT, SMTP, CORS e redirecionamentos de login.
3. Execute as migrations pelo Supabase CLI ou pelo serviço de migrations.
4. Crie o primeiro usuário no Auth e promova seu UUID em `public.platform_admins` usando uma conexão administrativa.
5. Crie a primeira organização, a associação de administrador e os estágios padrão do funil.
6. Aponte uma versão de homologação do Central para o Supabase e importe uma cópia dos dados.
7. Teste com pelo menos duas empresas: nenhum login deve conseguir consultar IDs, leads, mensagens ou arquivos da outra.
8. Faça o corte final em uma janela curta: bloqueie gravações no banco antigo, rode a carga incremental, valide contagens e altere as variáveis do aplicativo.

## Login e convites

O administrador cadastra nome, e-mail, empresa e perfil no Central. A associação pode existir antes do primeiro login com `user_id` vazio. Quando o usuário entra no Supabase Auth, o gatilho `handle_new_auth_user` vincula automaticamente o UUID ao e-mail previamente autorizado.

Papéis sugeridos:

- `Super administrador`: tabela separada `platform_admins`; administra a plataforma, nunca é concedido por um administrador de cliente.
- `Administrador`: usuários e configurações somente da própria organização.
- `Vendedor`: leads, funil, agenda e WhatsApp conforme permissões.
- `Visualizador`: consultas sem mutações comerciais.

## WhatsApp

Comece com a Meta WhatsApp Cloud API quando possível; ela oferece o caminho oficial e webhooks previsíveis. A Evolution API pode ser mantida como adaptador opcional por empresa.

Para entrada e atualização de status, o webhook deve:

1. validar assinatura ou token do provedor;
2. localizar a conexão e, por ela, a organização;
3. ser idempotente por `provider_message_id`;
4. gravar mensagem e atividade na mesma transação;
5. atualizar `delivered_at`, `read_at` e o contador do lead;
6. rejeitar eventos que não correspondam a uma conexão ativa.

Nunca use o token do WhatsApp no JavaScript do navegador. Envio e webhook pertencem ao backend.

## Storage por empresa

Use caminhos no formato `organization_id/document_id/versao/arquivo.ext`. A policy de Storage deve extrair o primeiro segmento e chamar `is_org_member`. Documentos privados também precisam verificar o proprietário ou uma permissão específica, além da organização.

## Backup e recuperação

- Backup completo diário do PostgreSQL e retenção fora da VPS.
- WAL/PITR quando o volume comercial justificar recuperação ponto no tempo.
- Backup separado dos objetos do Storage.
- Teste de restauração em outra máquina pelo menos mensalmente.
- Antes de cada migration destrutiva, snapshot identificado e plano de rollback.

## Critérios antes da produção

- Testes automatizados de RLS usando usuários de empresas diferentes.
- Convite, login, suspensão e troca de perfil validados.
- Segredos ausentes dos logs, respostas HTTP e bundle do navegador.
- Webhook com validação, repetição idempotente e fila de retentativas.
- Auditoria de ações administrativas.
- Restore de backup ensaiado e documentado.

