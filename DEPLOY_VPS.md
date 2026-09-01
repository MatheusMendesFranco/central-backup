# Deploy do Central CRM em VPS

Este runbook prepara uma única VPS Linux com Docker Compose, Caddy, HTTPS,
SQLite WAL e volume privado de documentos. Nenhum deploy é executado por este
repositório automaticamente.

Se estiver usando EasyPanel, siga [DEPLOY_EASYPANEL.md](DEPLOY_EASYPANEL.md):
não instale um segundo proxy Caddy e não publique portas concorrentes.

## 1. Pré-requisitos

- VPS atualizada, recomendação inicial: 4 vCPU, 8 GB RAM e SSD;
- Docker Engine com Compose v2;
- domínio apontando para a VPS;
- firewall liberando somente SSH restrito, 80/TCP, 443/TCP e 443/UDP;
- destino externo e criptografado para backups.

## 2. Configuração

```bash
cp .env.production.example .env.production
openssl rand -hex 32
openssl rand -hex 32
```

Use resultados diferentes em `NEXUS_MASTER_BOOTSTRAP_TOKEN` e
`CENTRAL_SECRETS_MASTER_KEY`. Preencha o domínio, nome e e-mail mestre. O
arquivo `.env.production` é ignorado pelo Git.

Valide antes de subir:

```bash
docker compose --env-file .env.production config --quiet
docker compose --env-file .env.production build --pull
```

## 3. Primeira inicialização

```bash
docker compose --env-file .env.production run --rm app npm run bootstrap:admin
docker compose --env-file .env.production up -d
docker compose --env-file .env.production ps
docker compose --env-file .env.production logs --tail=100 app proxy
```

O comando de bootstrap gera e exibe a senha temporária uma única vez quando
`NEXUS_MASTER_INITIAL_PASSWORD` estiver vazio. Guarde-a em um gerenciador de
senhas e acesse `https://SEU_DOMINIO/login`. O primeiro login exige a troca.
Depois:

1. remova `NEXUS_MASTER_INITIAL_PASSWORD` e `NEXUS_MASTER_BOOTSTRAP_TOKEN` de
   `.env.production`;
2. execute `docker compose --env-file .env.production up -d --force-recreate app`;
3. confirme que `npm run bootstrap:admin` recusa um segundo bootstrap;
4. entre em `/login` e gere convites pela área Administração.

## 4. Health checks

- `/api/health`: processo HTTP disponível;
- `/api/readiness`: banco, storage e chave mestra disponíveis.

O Compose só libera o proxy após readiness. Configure monitoramento externo no
endpoint de readiness, sem incluir cookies ou segredos.

## 5. Migrations e atualização

O startup aplica migrations pendentes em ordem e valida o checksum das já
aplicadas. Nunca edite uma migration aplicada; gere uma nova.

Procedimento de atualização:

```bash
npm test
docker compose --env-file .env.production build
docker compose --env-file .env.production run --rm app node scripts/backup-vps.mjs
docker compose --env-file .env.production up -d
docker compose --env-file .env.production ps
```

Fixe a imagem aprovada com uma tag de commit em `CENTRAL_IMAGE`. Não reutilize
a mesma tag em versões diferentes.

## 6. Backup

O comando usa a API de backup online do SQLite, copia os objetos e grava um
manifesto SHA-256:

```bash
docker compose --env-file .env.production exec app node scripts/backup-vps.mjs
```

Por padrão o backup fica em `/app/backups`; em produção monte esse caminho em
um volume/destino externo ou execute com `CENTRAL_BACKUP_PATH` apontando para o
destino montado. Copiar apenas o arquivo SQLite enquanto a aplicação grava não
é um backup válido.

Para consistência entre banco e documentos, bloqueie novas requisições e pause
escritores/jobs durante a cópia. Backups no mesmo disco não protegem contra
perda da VPS: exporte-os para um destino externo criptografado.

Defina RPO/RTO com o negócio. Referência inicial: diário, retenção de 30 dias e
uma cópia fora da VPS. O script não apaga backups automaticamente.

## 7. Ensaio de restore

Faça em host isolado. Primeiro valide o manifesto sem alterar dados:

```bash
CENTRAL_SQLITE_PATH=/tmp/restore/central.sqlite \
CENTRAL_STORAGE_PATH=/tmp/restore/storage \
node scripts/restore-vps.mjs --source=/caminho/do/backup
```

Após parar a instância de teste, repita com `--confirm`. O script renomeia dados
anteriores com sufixo `.pre-restore-*`, preservando recuperação manual. Suba a
aplicação, valide login, Tenant A/B, documentos, contagens e hashes.

## 8. Rollback

- Código sem migration incompatível: volte `CENTRAL_IMAGE` para a tag anterior.
- Migration aditiva: mantenha o schema e volte somente a imagem.
- Dados incompatíveis: pare a aplicação e restaure o backup validado; não tente
  `down migration` improvisada.
- Segredo ou incidente: revogue sessões, tokens de integração e acesso ao host;
  preserve logs e uma cópia forense antes de corrigir.

## 9. Logs e rotação

Aplicação e proxy escrevem JSON em stdout. Configure o daemon Docker com rotação
(`max-size` e `max-file`) ou envie a um coletor. Não registre bodies, cookies,
senhas, tokens, conteúdo de documentos ou prompts completos de clientes.

## 10. Checklist pós-deploy

- [ ] containers `healthy` e sem loop de restart;
- [ ] certificado TLS válido e HTTP redirecionando para HTTPS;
- [ ] headers CSP, HSTS, `nosniff` e frame denial presentes;
- [ ] bootstrap removido do ambiente;
- [ ] senha temporária trocada e sessões anteriores revogadas;
- [ ] login/logout e convite testados;
- [ ] usuário do Tenant A não acessa IDs do Tenant B;
- [ ] upload, download e exclusão de documento testados;
- [ ] backup copiado para fora da VPS e restore ensaiado;
- [ ] alerta de readiness, 5xx e disco configurado;
- [ ] plano de rollback e tag anterior registrados.
