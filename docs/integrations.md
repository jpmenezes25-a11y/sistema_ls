# Integrações e autenticação

## Login por e-mail

- A API recebe `POST /api/auth/request-code` com o e-mail normalizado.
- Ela sempre retorna uma resposta genérica para evitar enumeração de usuários.
- Se o usuário estiver ativo, gera um código numérico aleatório de 8 dígitos, armazena apenas o hash (Argon2id), validade de 10 minutos e no máximo 5 tentativas.
- O backend envia o código pela API transacional do Brevo. A chave da Brevo fica exclusivamente no cofre de segredos.
- `POST /api/auth/verify-code` valida o hash, expira e invalida o código em uso único; então cria a sessão/JWT.
- Limites mínimos: 3 envios por e-mail em 15 minutos e rate limit por IP. Registrar solicitações e verificações em auditoria, sem gravar o código.

## Conectores

| Fonte | Método | Sincronização | Credenciais armazenadas |
| --- | --- | --- | --- |
| Google Sheets | OAuth 2.0 Authorization Code, somente leitura | Leitura sob demanda e job incremental | access/refresh token cifrados; ID da planilha e intervalos |
| Omie | app_key e app_secret do aplicativo | Webhook para mudanças + reconciliação agendada | credenciais cifradas por conexão |
| Bling | OAuth 2.0 Authorization Code | Webhook assinado + reconciliação incremental | access/refresh token cifrados, expiração e escopos |
| Conta Azul | OAuth 2.0 Authorization Code | Webhook quando disponível + reconciliação incremental | access/refresh token cifrados, expiração e escopos |
| PDV | Adaptador específico por fornecedor | Preferência por webhook; fallback incremental | segredo/token cifrado e configuração do fornecedor |

## Regras de armazenamento

- A tabela `integration_connections.credentials` deve armazenar um envelope cifrado com AES-256-GCM, usando uma chave mestre mantida em KMS/Secret Manager, nunca uma chave no banco.
- Os dados recebidos entram primeiro em `raw_events`, com hash de payload para idempotência; o worker normaliza depois para as tabelas de domínio.
- Cada webhook deve validar assinatura, registrar o evento e responder rapidamente. O processamento é assíncrono, idempotente e sujeito a retentativas.
- Tokens OAuth devem ser renovados por worker antes do vencimento. Falhas mudam a conexão para `ERROR` sem apagar o último estado sincronizado.
- A API não devolve segredos, refresh tokens ou payloads sensíveis ao navegador.

## Permissões

- Usuários BPO internos podem alterar dados, conforme sua função.
- Clientes recebem exclusivamente leitura, limitada ao grupo empresarial, companhia e unidade autorizados.
- O backend determina o escopo; filtros enviados pelo navegador nunca concedem acesso adicional.
