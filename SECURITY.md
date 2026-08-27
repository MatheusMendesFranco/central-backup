# Política de segurança

## Como reportar

Não abra uma issue pública com credenciais, dados de clientes ou passos de
exploração. Envie o relato de forma privada ao proprietário do repositório,
incluindo impacto, versão/commit e evidência mínima redigida.

## Controles implementados

- RBAC deny-by-default e escopo por organização em API, documentos, WhatsApp e IA;
- bootstrap do primeiro administrador por secrets, guarda atômica e token
  comparado em tempo constante;
- senhas novas com bcrypt e custo 12; hashes PBKDF2 legados continuam válidos
  somente para migração não destrutiva;
- senha mestre temporária, troca obrigatória no primeiro acesso e revogação das
  sessões após troca ou recuperação;
- sessões aleatórias armazenadas apenas como SHA-256, expiração absoluta e por
  inatividade, versão de senha e cookies `HttpOnly`, `SameSite=Lax` e `Secure`;
- recuperação com token aleatório, temporário, de uso único e armazenado como hash;
- bloqueio progressivo, mensagem de login genérica e rate limiting persistente;
- tenant ativo vinculado à sessão; cabeçalhos do frontend não comprovam autorização;
- suporte Nexus em tenants somente com autorização temporária, aviso visual e auditoria;
- CSRF same-origin, rate limit persistente e limites de payload;
- arquivos privados com extensão allowlisted, magic bytes, limite de tamanho,
  `Content-Disposition: attachment` e `X-Content-Type-Options: nosniff`;
- destinos de WhatsApp validados por host HTTPS exato; redirects, IPs literais,
  `.local`, credenciais na URL e portas diferentes de 443 são rejeitados;
- erros externos viram mensagens estáveis com incident ID; tokens e detalhes do
  provedor não são enviados ao navegador;
- CSP, frame denial, referrer policy, permissions policy e HSTS sob HTTPS;
- audit de dependências de produção no CI.

## Segredos

Use valores diferentes para bootstrap e criptografia. Gere, por exemplo, com
`openssl rand -hex 32`. Não envie segredos em chat, issue, commit, imagem Docker
ou log. Depois do primeiro acesso, remova `NEXUS_MASTER_INITIAL_PASSWORD` e
`NEXUS_MASTER_BOOTSTRAP_TOKEN` do ambiente e reinicie o serviço.

Rotacionar `CENTRAL_SECRETS_MASTER_KEY` exige um procedimento de recriptografia
dos tokens de integração; não troque a chave diretamente enquanto houver
credenciais gravadas.

## Operação segura

- exponha somente 80/443 e SSH restrito;
- mantenha o container da aplicação sem porta pública e use o proxy TLS;
- proteja `/app/data` e os backups com permissão mínima;
- execute backup diário e valide restore em host isolado mensalmente;
- configure alertas externos para readiness, erros 5xx e espaço em disco;
- suspenda onboarding se qualquer teste de isolamento, migration ou restore falhar.

## Limitações conhecidas desta entrega

- não há MFA; a entrega automática de recuperação depende da configuração de
  `CENTRAL_PASSWORD_RESET_WEBHOOK_URL`;
- WhatsApp ainda envia sincronamente e não possui outbox/webhook completo;
- SQLite/volume local é somente para uma réplica;
- o schema PostgreSQL/RLS ainda precisa de dry-run e reconciliação completa;
- scanner antimalware, pentest e teste de carga são gates externos pendentes.

Esses itens impedem classificar o sistema como pronto para disponibilidade geral,
embora o P0 permita um beta privado controlado com monitoramento.
