# Política de segurança

## Como reportar

Não abra uma issue pública com credenciais, dados de clientes ou passos de
exploração. Envie o relato de forma privada ao proprietário do repositório,
incluindo impacto, versão/commit e evidência mínima redigida.

## Controles implementados

- RBAC deny-by-default e escopo por organização em API, documentos, WhatsApp e IA;
- setup do primeiro administrador com allowlist + token comparado em tempo constante;
- senhas com PBKDF2-HMAC-SHA256, salt aleatório e 600.000 iterações;
- sessões aleatórias armazenadas apenas como SHA-256, expiração de 12 horas e
  cookies `HttpOnly`, `SameSite=Lax` e `Secure` na VPS;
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
ou log. Depois do setup, remova `CENTRAL_BOOTSTRAP_TOKEN` e
`CENTRAL_BOOTSTRAP_ADMIN_EMAILS` do ambiente e reinicie o serviço.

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

- não há MFA nem recuperação automática de senha por e-mail;
- WhatsApp ainda envia sincronamente e não possui outbox/webhook completo;
- SQLite/volume local é somente para uma réplica;
- o schema PostgreSQL/RLS ainda precisa de dry-run e reconciliação completa;
- scanner antimalware, pentest e teste de carga são gates externos pendentes.

Esses itens impedem classificar o sistema como pronto para disponibilidade geral,
embora o P0 permita um beta privado controlado com monitoramento.
