# Preparação EasyPanel — 01/09/2026

## Base preservada

Branch de trabalho: `feat/easypanel-deployment`. Base local:
`1a1422c8799328f451a1439f0d649206a44a1bec`. O commit remoto do PR #6 é
`f959f2a643f8eb794836877f66678aef5a5d222e`; os dois possuem exatamente a mesma
árvore `e489c627545179e591719ad317d5ba2b258e5c3c`.

O worktree estava limpo. PR #6 ainda aberto na verificação; não foi integrado
automaticamente. Esta entrega parte dele para manter controle mestre, empresas,
webhooks WhatsApp e integração comercial. Não substitui `main` nem publica o beta.

## Mudanças

- `docker-compose.easypanel.yml`: app único, sem proxy duplicado ou porta pública,
  volumes persistentes, processo não-root/read-only, healthcheck e logs limitados.
- `.env.easypanel.example` e `.gitignore`: modelo sem credenciais reais.
- `Dockerfile`: diretórios de dados/backups graváveis pelo UID 1000.
- `server/proxy-config.mjs`, `server/vps.mjs`, `lib/security/request.ts`: modo
  Traefik explícito, hosts delimitados, cookies Secure e IP normalizado proveniente
  apenas do header sob responsabilidade do proxy.
- `tests/proxy-config.test.ts`, `tests/vps-http.test.mjs`: validação de configuração,
  spoofing de headers e repetição do fluxo completo de autenticação/RBAC/A-B nos
  dois perfis de proxy.
- `scripts/test-container.mjs`, CI: execução da imagem construída, console de
  bootstrap, login, persistência após recriação, backup e restore em volume isolado.
- `README.md`, `DEPLOY_EASYPANEL.md`, `DEPLOY_VPS.md`: runbooks; corrigido também
  `--env-file` para interpolação de domínio no Compose tradicional.

Nenhuma migration, alteração de schema, biblioteca ou tela foi adicionada.
Next/Vinext, D1/R2 no Sites e SQLite/arquivos privados na VPS permanecem.

## Verificação local

Node 22.23.2, instalação limpa com `npm ci`:

| Verificação | Antes | Depois |
| --- | --- | --- |
| Lint | Aprovado | Aprovado |
| TypeScript | Aprovado | Aprovado |
| Testes | 56/56 | 59/59 |
| Build (incluído em `npm test`) | Aprovado | Aprovado |
| Auditoria de produção | 0 vulnerabilidades | 0 vulnerabilidades |

Docker não estava disponível no ambiente local. O teste real de container foi
incluído no job `container`; consulte a execução do PR para seu resultado. O
smoke test gera credenciais e volumes descartáveis, sem usar dados de clientes.

## Limites e pendências

- Homologação na VPS real: TLS/DNS/firewall, headers confiáveis, domínio,
  permissões dos volumes e restauração de dados reais ainda precisam ser testados.
- Não foram medidos throughput, capacidade por empresa ou latência em Hostinger.
  Não há comparação visual antes/depois: a interface não mudou nesta entrega.
- Não há migração automática de dados D1/R2 para esta instalação.
- Uma réplica somente; múltiplas réplicas/HA exigem arquitetura de dados própria.
- Backup externo, retenção e alerta de disco não são provisionados por este código.
- Evolution, Redis, banco do provedor, filas/outbox e automações de email não são
  instalados nem configurados por esta entrega.
- Nenhum domínio, segredo, webhook de deploy ou servidor foi alterado.

Próximo passo: seguir [DEPLOY_EASYPANEL.md](../DEPLOY_EASYPANEL.md) com a versão
aprovada no CI e realizar homologação antes de receber clientes.
