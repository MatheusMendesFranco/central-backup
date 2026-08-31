# WhatsApp Evolution: QR Code, webhook e automações

Esta entrega adiciona a fundação funcional para receber mensagens da Evolution
API e, conforme a opção de cada empresa, criar ou atualizar registros na base de
leads, no funil e na fila de follow-ups. O processamento é isolado por
`organization_id`, autenticado e idempotente.

## Pré-requisitos na VPS

1. Publique o CRM e uma instalação da Evolution API em domínios HTTPS
   diferentes, por exemplo `crm.exemplo.com` e `wa.exemplo.com`.
2. Não exponha banco, Redis ou painel interno da Evolution diretamente à
   internet. Exponha apenas a API atrás de TLS, autenticação e firewall.
3. Adicione somente o hostname da Evolution em
   `CENTRAL_EVOLUTION_ALLOWED_HOSTS`, sem protocolo ou caminho.
4. Reinicie o container do CRM depois de alterar o ambiente.
5. Aplique a migration `0014_wet_spitfire.sql` pelo fluxo normal de deploy.

O CRM recusa HTTP, IP literal, host fora da allowlist, credencial embutida na
URL, porta arbitrária e redirecionamento. Caddy remove cabeçalhos de IP enviados
pelo cliente e grava o endereço observado pelo proxy em um cabeçalho interno.

## Conectar uma empresa

1. Entre na empresa com `whatsapp:settings`.
2. Abra **WhatsApp → Nova conexão**.
3. Escolha **Evolution API**, informe o nome exato da instância, a URL HTTPS
   permitida e a API key.
4. Salve a conexão. A chave é criptografada e nunca volta ao navegador.
5. Em **Automação de entrada**, selecione a conexão e clique em **Ler QR Code**.
6. Escaneie o QR Code no aplicativo WhatsApp. O QR não é armazenado nem
   enviado a logs.

A instância precisa existir na Evolution antes da leitura do QR. A criação ou
administração da instância continua sendo responsabilidade da instalação da
Evolution; o CRM solicita somente a conexão da instância configurada.

## Configurar o webhook

1. Marque os destinos desejados: base de leads, funil e/ou follow-up.
2. Selecione a etapa inicial e o responsável padrão quando aplicável.
3. Salve a automação.
4. Clique em **Gerar segredo**. Copie-o imediatamente: ele é exibido uma única
   vez e apenas seu hash fica no banco.
5. Na Evolution, cadastre a URL mostrada pelo CRM para o evento
   `MESSAGES_UPSERT`/`messages.upsert`.
6. Envie o segredo no header `Authorization: Bearer SEU_SEGREDO`. Também é
   aceito `X-Webhook-Secret` quando a versão da Evolution não permitir alterar
   `Authorization`.

Se a versão instalada da Evolution não suportar headers personalizados em
webhooks, configure o reverse proxy privado em frente ao endpoint para inserir
o header. Nunca coloque o segredo na query string.

## Comportamento do gatilho

- mensagens enviadas pelo próprio número, grupos e broadcasts são ignorados;
- somente números diretos reconhecidos são processados;
- o ID da mensagem do provedor impede duplicidade por empresa e conexão;
- o payload bruto não é persistido: fica somente um digest, metadados mínimos e
  a mensagem necessária ao CRM;
- leads existentes são localizados pelo telefone/WhatsApp antes de criar outro;
- a etapa do funil sempre é validada contra a empresa da conexão;
- follow-ups usam um marcador idempotente para que retries não dupliquem tarefas;
- erros do provedor não são devolvidos ao cliente e recebem um ID de incidente;
- toda alteração relevante gera auditoria.

O processamento do backend ocorre no recebimento do webhook. Na tela de
WhatsApp, o usuário pode ativar alertas sonoros; essa opção exige um clique por
restrição dos navegadores e consulta somente o endpoint específico de eventos,
pausando quando a aba está oculta.

## Teste de aceite

Use duas empresas e dois números diferentes:

1. envie a mesma mensagem/evento duas vezes e confirme um único registro;
2. confirme que a Empresa A não vê nem altera regras, mensagens ou leads da B;
3. teste separadamente cada combinação de base, funil e follow-up;
4. desative a regra e confirme resposta não autorizada ao webhook;
5. gire o segredo e confirme que o anterior deixa de funcionar;
6. teste mensagem própria, grupo, payload inválido e corpo acima de 64 KiB;
7. confirme auditoria, alerta sonoro opt-in e atualização da lista;
8. revogue a API key e confirme erro público genérico, sem detalhes internos.

## Limites desta fase

O envio de mensagens existente ainda é síncrono. Outbox transacional, worker,
retry exponencial, dead-letter queue e reconciliação completa continuam sendo a
próxima fase antes de alto volume. A Evolution é uma dependência operacional
externa e deve ter backup, monitoramento e política própria de atualização.
