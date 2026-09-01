# Central CRM no EasyPanel

Perfil para **uma VPS, uma réplica**, com Node 22/Vinext, SQLite WAL e documentos
privados em volume local. Preserva o frontend, login mestre, login das empresas,
permissões e integrações existentes. Não exige Supabase ou PostgreSQL para o CRM.
Não publica automaticamente e não transfere dados do beta Sites/D1/R2.

## 1. Preparar a VPS

- EasyPanel instalado e atualizado, com serviço Compose disponível;
- domínio próprio apontando para a VPS e HTTPS configurado no painel;
- acesso administrativo ao painel restrito e protegido; SSH por chave;
- destino externo criptografado para backups e alertas de disco/indisponibilidade.

8 GB de RAM são um ponto de partida para um beta pequeno, não uma capacidade
homologada. Build, CRM e Evolution competem por CPU/RAM/disco; acompanhe consumo
antes de adicionar automações. SQLite local não suporta escalabilidade horizontal
neste perfil. Não use múltiplas réplicas nem volumes NFS/SMB.

## 2. Conectar o GitHub

Crie um projeto e um serviço **Compose**, com origem Git:

| Campo | Valor desta entrega |
| --- | --- |
| Repository URL | `https://github.com/MatheusMendesFranco/central-backup.git` |
| Branch/ref | `feat/easypanel-deployment` (depois, fixe o commit aprovado no CI) |
| Build Path | `/` |
| Docker Compose File | `docker-compose.easypanel.yml` |
| Serviço interno | `app` |
| Porta interna | `3000`, protocolo HTTP |

Não selecione `main` antes de integrar os PRs pendentes: ela pode não conter os
logins e melhorias desta branch. Repositório privado exige deploy key somente
leitura. Não forneça ao painel um token pessoal com acesso a outros repositórios.

O arquivo já contém build, volumes e healthcheck. Não publique a porta 3000 no
host, não adicione Caddy e não utilize `docker-compose.yml` neste serviço: esse
outro arquivo é destinado ao deploy sem EasyPanel.

## 3. Configurar o ambiente

No **Environment**, substitua qualquer modelo importado automaticamente pelo
conteúdo de [.env.easypanel.example](.env.easypanel.example). Habilite
**Create .env file**. Preencha no painel, nunca no Git/chat:

- `CENTRAL_DOMAIN`: hostname público sem protocolo ou caminho;
- `NEXUS_MASTER_EMAIL` e `NEXUS_MASTER_NAME`: sua identidade administrativa;
- `NEXUS_MASTER_INITIAL_PASSWORD`: senha temporária aleatória com 24+ caracteres,
  maiúscula, minúscula, número e símbolo;
- `NEXUS_MASTER_BOOTSTRAP_TOKEN`: segredo aleatório de 32+ caracteres;
- `CENTRAL_SECRETS_MASTER_KEY`: outro segredo aleatório de 32+ caracteres.

Use gerenciador de senhas. Para cada um dos dois tokens, pode executar
`openssl rand -hex 32` no terminal privado da VPS. Gere valores diferentes.
Use aspas simples no editor `.env` para senhas com `$`; não inclua aspas simples
na própria senha. Não mostre o ambiente resolvido em logs ou screenshots.

Sem os secrets iniciais o servidor recusa o primeiro startup. Integrações
opcionais podem ficar vazias. A chave mestra protege tokens existentes: guarde
cópia segura e **não a troque nem a perca** ao atualizar o serviço.

## 4. Primeiro deploy e acesso mestre

1. Faça Deploy e aguarde o build e `/api/readiness` responderem 200.
2. Na área Domains, conecte seu hostname ao serviço `app`, porta 3000, HTTP
   interno. Habilite HTTPS público e redirecionamento HTTP para HTTPS.
3. No terminal do container `app`, em `/app`, execute `npm run bootstrap:admin`.
   Se sua edição do painel não oferecer terminal Compose, use SSH e
   `docker exec -it ID_DO_CONTAINER_APP node scripts/bootstrap-admin.mjs`.
4. Acesse `https://SEU_DOMINIO/login`, entre com a credencial temporária e faça
   a troca obrigatória. O mestre é encaminhado para `/admin`.
5. Remova a senha inicial e o token de bootstrap do Environment e faça novo
   Deploy, **mantendo os mesmos volumes**. Login e dados devem continuar válidos.

Bootstrap é único e auditado; uma segunda execução é recusada. O login inicial
também pode concluir o bootstrap com os secrets configurados; prefira a criação
explícita pelo terminal antes de liberar acesso público. Não há conta ou senha
mestre universal embutida no código. Convites e empresas são administrados pelo
painel existente. Clientes continuam usando `/login` e suas permissões atuais.

## 5. Fronteira de confiança do proxy

`CENTRAL_PROXY_MODE=traefik` usa somente `X-Real-IP`, preenchido/sanitizado pelo
Traefik, para limites de acesso e auditoria. Ignora `X-Central-Client-IP`,
`X-Forwarded-For` e `CF-Connecting-IP` enviados pelo cliente. IP inválido cai num
bucket conservador `unknown`. O modo padrão Caddy/Workers permanece preservado.

Obrigatório: app sem porta pública; somente Traefik na frente; forwarded headers
**não** configurados com `insecure=true` nem trusted IPs amplos. Não coloque
containers não confiáveis na rede do CRM. Quem controla o host/rede interna é
parte da fronteira de confiança. Se introduzir Cloudflare/CDN/outro proxy, revise
os IPs confiáveis e valide o rate limit real antes de liberar usuários.

O processo exige hosts explícitos e cookies Secure no modo Traefik, mas não tem
como inspecionar a configuração externa do EasyPanel. TLS, firewall e a cadeia
real de proxies precisam ser verificados na VPS.

## 6. Persistência, backup e restauração

| Volume | Conteúdo | Regra |
| --- | --- | --- |
| `central_data` | `/app/data`: SQLite, WAL e documentos | Não apagar/renomear; uma réplica |
| `central_backups` | `/app/backups`: snapshots e manifestos | Exportar regularmente para fora da VPS |

Os nomes físicos recebem prefixos do projeto Compose. Preserve projeto,
serviço e volumes em atualizações. Não use `down -v` ou Destroy para atualizar.
O container executa como UID/GID 1000; volumes novos herdam as permissões da
imagem. Bind mounts e volumes antigos exigem dono 1000 e permissões restritas
nos diretórios exatos — nunca `chmod 777` ou ajuste recursivo no host inteiro.

Na console de `app`: `node scripts/backup-vps.mjs`. O script usa backup online
do SQLite e manifesto SHA-256, mas a cópia de documentos não é uma transação
conjunta com o banco. Para snapshot consistente, bloqueie entrada em manutenção,
pause integrações/jobs e aguarde requisições em andamento antes do backup. A
página de manutenção, sozinha, não interrompe escritores internos.

Copie snapshots para destino externo criptografado e guarde a chave mestra em
cofre separado. Um snapshot genérico de volume em uso não substitui este fluxo.
Defina retenção/RPO/RTO; nada aqui apaga backups automaticamente. Não exponha
backups por domínio HTTP.

Restore: em ambiente isolado, monte o snapshot em `/app/backups`, com um volume
de dados **novo**, e valide:

```bash
node scripts/restore-vps.mjs --source=/app/backups/NOME_DO_SNAPSHOT
```

Depois execute o mesmo comando com `--confirm`, sem nenhum processo do CRM
usando o volume destino. Não rode restore confirmado na console do app ativo.
Suba a instância isolada e valide login, empresas A/B, contagens e documentos.
O CI também ensaia backup/restore com dados sintéticos; isso não comprova a
recuperação dos seus dados reais nem o RTO da VPS.

## 7. Atualizar e voltar versão

Fluxo: mudança em branch → PR → Quality gate verde → backup → selecionar ref
aprovada → Deploy → smoke test. Mantenha uma réplica, janela de manutenção e
recriação stop-first; não habilite rolling/zero-downtime com dois processos
compartilhando este banco. Migrations pendentes são aplicadas no startup com
checksum; esta entrega não cria migration.

Registre commit anterior, snapshot e configuração. Para rollback sem mudança
incompatível de schema, selecione o commit anterior e faça Deploy. Mudança
incompatível requer parar o serviço e recuperar um backup validado; nunca
improvisar `down migration`. Veja também [DEPLOY_VPS.md](DEPLOY_VPS.md).

Inicialmente deixe deploy manual. Na próxima etapa podemos conectar um trigger
do EasyPanel a um workflow **posterior ao CI e à aprovação de produção**. Sua
URL é segredo: fica em GitHub Actions Secrets, não no código. Nenhum trigger,
webhook GitHub, secret ou configuração de VPS foi criado por esta entrega.

## 8. Evolution e automações

Evolution API, seus requisitos de banco/Redis e automações ficam em serviços
separados, com segredos e limites próprios. Não são instalados pelo Compose do
CRM. Configure HTTPS, allowlist `CENTRAL_EVOLUTION_ALLOWED_HOSTS` e tokens pelo
fluxo existente: [WhatsApp/Evolution](docs/WHATSAPP_EVOLUTION_AUTOMATION.md).
Tokens de provedores e dados de produção não são necessários para testar o CRM.

## 9. Validação antes de receber clientes

- CI verde: instalação, lint, TypeScript, suíte, build, auditoria, secret scan
  e teste real do container (bootstrap, persistência, backup/restore isolado).
- DNS/TLS, redirect HTTPS e porta 3000 não pública verificados na VPS.
- Login mestre, empresa, convite, suspensão e isolamento A/B validados.
- Secrets de bootstrap removidos e login repetido após redeploy.
- Upload/download e webhook Evolution testados com conta de teste.
- Backup externo recuperado, alertas de disco/memória/5xx e plano de rollback.

Não confunda imagem compilada ou CI aprovado com deploy da VPS homologado.
Não há alteração visual nesta entrega; ver a mesma interface é esperado.

Referências consultadas em 01/09/2026: [Compose no EasyPanel](https://easypanel.io/docs/services/compose)
e [trust de forwarded headers no Traefik](https://doc.traefik.io/traefik/reference/install-configuration/entrypoints/#forwarded-headers).
