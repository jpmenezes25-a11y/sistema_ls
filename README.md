# LS Embalagens — Gestão financeira

Sistema financeiro exclusivo da matriz da LS Embalagens. Interface responsiva no estilo Industrial moderno, com azul-marinho e azul-petróleo. Banco PostgreSQL, API NestJS e interface HTML/CSS/JavaScript. Hospedagem preparada para Vercel e PostgreSQL do Supabase.

## O que está implementado

- Cadastro único do gestor com e-mail e senha, ativação protegida, sessão em cookie HttpOnly, logout e recuperação por código guardado no cadastro.
- Contas bancárias, dinheiro, aplicações e cartões corporativos, com data e saldo inicial.
- Clientes e fornecedores com nome e classificação; uma pessoa pode ser ambos.
- Plano inicial de categorias editável, sem centros de custo, aprovações, anexos ou bloqueio mensal.
- Contas a pagar e receber com competência, vencimento, previsão, parcelas, recorrências por quantidade de meses e reajuste anual.
- Baixas parciais e agrupadas, descontos, juros, multas, tarifas e retenções. Cheques são baixados na compensação; cartões recebíveis são baixados no crédito efetivo.
- Adiantamentos por pessoa, utilização posterior sem nova movimentação de caixa e estorno da utilização.
- Cancelamento, estorno, devolução, acompanhamento manual de cobrança, renegociação e baixa sem caixa, preservando histórico.
- Antecipação bancária de recebíveis selecionados, com taxas separadas. O registro pode identificar cartão ou boleto; não há acompanhamento de coobrigação.
- Empréstimos e financiamentos com principal recebido, amortização e encargos separados. A distribuição inicial é uniforme e pode ser ajustada conforme o contrato.
- Fluxo diário, semanal e mensal, consolidado ou por conta, com projeção de pelo menos dois meses à frente.
- DRE gerencial por competência, CPV mensal informado pelo gestor, Dashboard e Desempenho por meses, metas e categorias.
- Importação de lançamentos por modelo XLSX/CSV; extratos OFX/CSV com prévia, deduplicação e conciliação parcial, agrupada e manual.
- Excel com lançamentos, movimentações, contas, CPV, metas, DRE, desempenho, fluxo e histórico.
- Backup integral criptografado e restauração em banco vazio, com verificação; alerta na interface quando não há cópia recente.

## Executar neste computador

Requer Node.js 22 ou superior e Docker Desktop em funcionamento.

```powershell
npm.cmd ci
npm.cmd run setup:local
docker compose up -d db
npm.cmd run migrate
docker compose up -d --build
```

Abra **http://localhost:18091**. No modo normal, use o valor de `LS_SETUP_TOKEN` no arquivo `.env` para ativar o gestor e escolher nome, e-mail e senha. O código de recuperação aparece uma única vez; guarde-o separado da senha. Depois do cadastro, a ativação adicional é recusada. Não existe senha padrão.

Para testar localmente sem cadastro ou senha, configure `LS_TEST_ACCESS=true` em `.env` e execute `docker compose up -d --build`. A interface abre diretamente com o perfil Gestor de testes. Esse acesso exige `NODE_ENV=development`, hostname local e ambiente fora do Vercel. Em produção, a autenticação continua obrigatória mesmo com essa variável habilitada. Os lançamentos de teste ficam salvos no banco local. Para voltar ao cadastro/login, altere para `LS_TEST_ACCESS=false` e recrie a API com `docker compose up -d api`.

`setup:local` preserva os segredos existentes. O `.env` não é versionado nem enviado à imagem Docker. Não compartilhe seu conteúdo. A instalação não cadastra movimentações ou empresas fictícias na LS.

A migração cria somente o schema privado `ls_finance`. As tabelas e os dados antigos do BPO em `public` são preservados e não são misturados ao novo financeiro. Os arquivos de código antigos permanecem como referência, mas os módulos antigos não são registrados na aplicação e seus endpoints não são disponibilizados.

Para executar a API sem o container: `npm.cmd run build`, depois `npm.cmd start`. A API também serve a interface em http://localhost:3000. Após alterações no código, execute novamente o build; `start:dev` observa os arquivos compilados.

## Regras financeiras

Valores são persistidos em centavos inteiros. Datas financeiras são `date`, sem conversão por fuso; a data de hoje usa America/Sao_Paulo. Parcelamentos preservam o total em centavos e ajustam vencimentos ao último dia do mês quando necessário.

Na DRE, títulos confirmados entram por competência; estimativas não entram. Compras de insumos e gastos classificados como produção ficam fora da dedução direta porque compõem o CPV mensal informado pelo gestor. Informe o CPV mesmo quando for zero; meses com vendas sem CPV informado são sinalizados. O gestor deve incluir no CPV todos os gastos industriais classificados dessa forma. Categorias operacionais e financeiras continuam sendo deduzidas separadamente.

Os títulos de uma renegociação não reconhecem novamente receitas/despesas: substituem apenas o saldo a liquidar. Perdas não são recebimentos. Adiantamentos movimentam a conta quando ocorrem; sua aplicação posterior apenas reduz o saldo do título.

Saldo inicial, principal de empréstimos, aportes e distribuição de lucros não são receitas ou despesas da DRE. Transferências internas são excluídas dos totais de entradas/saídas consolidados e aparecem nos movimentos individuais. Cartões corporativos ficam fora do caixa disponível; pagar a fatura é uma transferência da conta bancária para a conta do cartão. Não registre novamente como despesa a compra já lançada no cartão.

Juros, multas, descontos e tarifas das baixas são reconhecidos no mês da liquidação. Retenções reduzem o dinheiro recebido/pago e ficam discriminadas no Excel e no detalhe da baixa; a compensação tributária continua com o contador. O sistema não calcula impostos, não emite notas, não inicia pagamentos e não acompanha estoque, produção ou coobrigação de antecipações.

Recorrências geram a quantidade de meses informada (até 120); não dependem de um agendador. Nos parcelamentos, a competência original permanece, enquanto a recorrência avança competência e vencimento. Para obrigações com competências diferentes, utilize recorrência ou ajuste individualmente.

A projeção consolidada considera os títulos em aberto pelo vencimento, incluindo estimativas. Títulos vencidos são previstos para hoje; isso é uma hipótese de planejamento, não uma confirmação de recebimento. A visão por conta contém somente movimentos efetivos, pois o título ainda não tem uma conta de liquidação definida.

## Importações

Baixe os modelos na tela Importações. Lançamentos: `referencia`, `tipo` (`pagar` ou `receber`), `pessoa`, `descricao`, `categoria`, `valor`, `competencia`, `vencimento`, `estimado` (`sim`/`não`). Referências devem ser únicas e categorias devem existir para o tipo. Pessoas novas são cadastradas; pessoas existentes podem ser ampliadas para cliente e fornecedor.

Extrato CSV: `data`, `descricao`, `valor` (positivo para entrada, negativo para saída), `identificador`. OFX utiliza FITID. Mantenha identificadores estáveis para deduplicação inequívoca; sem identificador, a comparação usa data, valor, descrição e ocorrência no arquivo. Arquivos parcialmente sobrepostos com movimentos idênticos sem identificador exigem conferência do gestor.

Datas: AAAA-MM-DD ou DD/MM/AAAA. CSV UTF-8, com vírgula ou ponto e vírgula como separador e aspas para campos que contenham separadores. Aceita valores brasileiros como `1.234,56`. Limites por arquivo: 3 MB e 1.000 registros. Fórmulas devem ser convertidas em valores antes de importar XLSX. Toda importação tem prévia e confirmação; linhas inválidas impedem a importação do lote.

Importar extrato não liquida títulos nem duplica movimentos automaticamente. Na Conciliação, associe o extrato a um ou mais movimentos, ou registre uma movimentação identificada, como tarifa. Se ainda não souber a origem, registre como não identificado: o valor afeta o saldo e fica fora da DRE, com alerta de resultado incompleto. Classifique posteriormente em Contas e caixa. Antes de estornar movimento conciliado, desfaça o vínculo com o extrato.

## Vercel e Supabase

A publicação aguarda o projeto Supabase exclusivo da LS, a ser indicado pelo responsável. Nenhum projeto existente de outra aplicação foi alterado.

1. Crie/identifique o projeto exclusivo no Supabase, mantendo o plano gratuito.
2. Configure `MIGRATION_DATABASE_URL` para uma conexão administrativa direta ou de sessão e execute `npm.cmd run migrate` a partir de um ambiente seguro. Não coloque a senha administrativa no navegador ou no código.
3. Crie a role restrita `ls_api` seguindo `infra/supabase-api-role.sql`, fornecendo a senha por canal seguro. Não exponha `ls_finance` na Data API.
4. No projeto Vercel, selecione este diretório como raiz e o preset **NestJS**. Mantenha a opção **Output Directory** sem override. O `vercel.json` configura NestJS e o build; `public/` é gerado pelo build e servido como conteúdo estático. Não adicione uma regra `functions` para `src/main.ts`: ela causa o erro `[unused_function]` antes da compilação na CLI 68.6.0. O preset detecta a entrada NestJS automaticamente. O certificado SSL é carregado por um caminho estático no serviço do banco para ser incluído no pacote da API, mantendo a verificação TLS.
5. Configure `DATABASE_URL` com a role `ls_api` no pooler de transações do Supabase (porta 6543), conexão SSL e pool limitado. Configure também `LS_SETUP_TOKEN` com um segredo novo, `CORS_ORIGIN` com a URL pública e `NODE_ENV=production`. `MIGRATION_DATABASE_URL` não é necessária no runtime.
6. Publique, confira `/api/health`, faça a ativação do gestor e configure os backups antes de depender do sistema para os registros reais.

O Supabase é usado como PostgreSQL privado. A autenticação por senha é gerenciada pela API, com scrypt e sessões revogáveis; o e-mail não depende de SMTP para entrar ou recuperar com o código guardado. Não há chaves Supabase ou senhas do banco na interface.

As conexões Supabase podem utilizar `sslmode=verify-full&sslrootcert=infra/certs/supabase-root-2021.crt`. O certificado público da CA Supabase está incluído nos arquivos de implantação; a verificação TLS permanece habilitada. Na senha da URI, substitua o marcador inteiro `[YOUR-DATABASE-PASSWORD]`, sem manter os colchetes, e codifique caracteres reservados como `#` e `@`.

Para preparar o projeto com a conexão administrativa de sessão já preenchida, execute `node scripts/configure-supabase.cjs`. O comando aplica as migrações, cria a role restrita `ls_api` com senha aleatória e configura `DATABASE_URL` e `DOCKER_DATABASE_URL` em `.env`. Não substitui a senha de uma role existente. Neste computador, a aplicação utiliza o pooler de sessão na porta 5432, pois a porta 6543 apresentou timeout. O pool da aplicação fica limitado a uma conexão por instância. O Compose mantém o banco local e seu volume preservados; com `DOCKER_DATABASE_URL` preenchida, a API usa o Supabase. Para voltar ao banco local no Docker, deixe `DOCKER_DATABASE_URL` vazia e recrie a API.

Referências oficiais: [NestJS no Vercel](https://vercel.com/docs/frameworks/backend/nestjs), [conexões PostgreSQL no Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres).

## Resumo diário por e-mail (Brevo)

O resumo diário é enviado às **7h de Brasília** para o e-mail do gestor cadastrado em `ls_finance.manager`. Não utiliza o perfil de acesso local sem senha. Contém contas a pagar e a receber **com vencimento no dia**, nome do cliente/fornecedor, descrição, saldo em aberto e totais separados. Desconta baixas parciais, adiantamentos aplicados e baixas sem caixa, respeitando estornos; exclui contas quitadas, canceladas, perdidas e substituídas por renegociação. Estimativas aparecem identificadas. Dias sem contas também geram um resumo. Não inclui contas vencidas em dias anteriores. A referência de data é sempre `America/Sao_Paulo`.

Para ativar:

1. No Brevo, abra **SMTP e API > Chaves de API**, gere uma chave para este sistema e preencha `BREVO_API_KEY` no `.env`. Utilize uma chave de API, e não uma chave SMTP.
2. Em **Configurações > Remetentes, domínios e IPs**, cadastre/verifique o remetente e autentique seu domínio conforme as instruções do Brevo. Preencha `BREVO_SENDER_EMAIL`; `BREVO_SENDER_NAME` já sugere `LS Embalagens`. Não é necessário criar um template.
3. Confirme que o gestor está cadastrado com o e-mail que receberá o resumo. O modo de teste local não cria esse cadastro.
4. Execute `npm.cmd run setup:local` para gerar `CRON_SECRET` sem substituir os segredos existentes. Aplique a migração de controle de envios com `npm.cmd run migrate` e execute `npm.cmd run build`.
5. Altere `DAILY_SUMMARY_ENABLED=true`. A variável começa desativada para permitir preparar o remetente e a chave antes do primeiro envio.
6. Escolha **um** dos agendadores abaixo. Para fazer um envio real imediatamente, execute `npm.cmd run summary:daily`; ele usa os dados do dia e conta como o envio daquele dia.

**Windows:** com o fuso do Windows configurado para Brasília, execute `powershell -File scripts/install-daily-summary-task.ps1`. A tarefa roda diariamente às 7h, inclusive fins de semana, utilizando diretamente o banco e o Brevo; não exige navegador ou API local aberta. Requer Node.js, dependências instaladas, build atualizado, computador ligado, usuário conectado ao Windows e internet. Se o horário for perdido, o Windows tenta ao ficar disponível. A tarefa usa a sessão do usuário atual, sem armazenar sua senha do Windows. Confira o histórico e o resultado da tarefa no Agendador de Tarefas; zero indica sucesso. Mantenha o Windows com data e fuso corretos.

**Vercel:** copie `DAILY_SUMMARY_ENABLED`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` e `CRON_SECRET` para as variáveis de produção, além das configurações já exigidas pela API, e publique a nova versão. O `vercel.json` agenda `GET /api/cron/daily-summary` às `10:00 UTC` (7h de Brasília). A rota exige `Authorization: Bearer <CRON_SECRET>` mesmo em modo local sem senha; nunca passe o segredo na URL. No plano Hobby o disparo pode acontecer entre 7h e 7h59. Para um horário mais preciso sem mudar de plano, utilize o agendador Windows. O cron da Vercel funciona na implantação de produção e não executa automaticamente em desenvolvimento.

O controle em `ls_finance.daily_email_summaries` impede envios repetidos no mesmo dia mesmo com chamadas concorrentes ou reinícios. `sent` significa aceitação pelo Brevo, não confirmação de chegada à caixa de entrada; acompanhe entrega/rejeição nos logs transacionais do provedor. Falhas confirmadas de rejeição (`failed`) podem ser tentadas novamente. Timeout, falha de rede ou resposta incerta bloqueiam repetição automática (`uncertain` ou `sending`), evitando duplicação: confira primeiro os logs do Brevo; somente depois de confirmar que não houve aceitação, um administrador pode alterar o estado para `failed` e repetir o envio. Não há novas tentativas automáticas do cron diário após falha; acompanhe os logs. A reserva é persistida antes de chamar o Brevo, sem manter transação do banco aberta durante a chamada externa. Os logs do agendador não incluem destinatário nem valores financeiros. Nenhum envio ocorre só por iniciar a API ou executar o build.

Referências: [envio transacional Brevo](https://developers.brevo.com/docs/send-a-transactional-email), [criar chave de API](https://developers.brevo.com/reference/quickstart-reference), [segurança do cron Vercel](https://vercel.com/docs/cron-jobs/manage-cron-jobs), [precisão no Vercel Hobby](https://vercel.com/docs/cron-jobs/usage-and-pricing).

## Backup e recuperação

Objetivo acordado: perda máxima de uma hora, com preferência por execução a cada 30 minutos. O agendamento e um destino independente precisam ser configurados; apenas ter o script no projeto não atende ao objetivo. Vercel Hobby não oferece cron a cada 30 minutos; por isso não há um cron incompatível no `vercel.json`.

Configure `BACKUP_DATABASE_URL` (ou `DATABASE_URL`), `BACKUP_ENCRYPTION_KEY` (32 bytes em base64) e `BACKUP_DIR` (diretório protegido em armazenamento independente). Execute `npm.cmd run backup`. O arquivo é comprimido, criptografado com AES-256-GCM, gravado atomicamente e verificado antes de registrar sucesso no sistema. Inclui gestor, senha protegida, dados e histórico; não restaura sessões. Guarde uma cópia da chave separada dos backups.

Em um computador Windows que permaneça ligado e com acesso ao banco e ao destino, instale o agendamento:

```powershell
powershell -File scripts/install-backup-task.ps1
```

O Windows executará a cada 30 minutos. Máquina desligada, falhas de rede ou sincronização incompleta podem impedir o objetivo de uma hora; monitore o horário da última cópia, mantenha espaço disponível e teste restauração periodicamente. Um diretório no mesmo disco do banco não é proteção independente. A implantação em nuvem exige escolher esse destino/agendador; isso está pendente, sem contratação de serviço pago.

Restaure somente em um banco de recuperação vazio, já migrado e sem a API iniciada (a inicialização cria categorias):

```powershell
$env:RESTORE_DATABASE_URL='CONEXAO_DO_BANCO_VAZIO'
$env:LS_RESTORE_CONFIRM='LS_EMBALAGENS'
node --env-file=.env scripts/backup.cjs restore CAMINHO_DO_ARQUIVO.lsbackup
```

A restauração recusa sobrescrever tabelas que já tenham dados. Após conferir os totais, configure a API para o banco recuperado.

## Verificações

```powershell
npm.cmd run check
npm.cmd run build
npm.cmd run test:summary
npm.cmd run test:finance -- --browser
npm.cmd audit
```

Os testes usam bancos temporários identificados como `ls_test_*`, criados e removidos pelo próprio teste, sem cadastrar gestor ou movimentações no banco de uso. Verificam acesso, isolamento por autenticação, centavos, parcelas, recorrência e reajuste, baixas concorrentes, adiantamentos, estornos, renegociação, perdas, devoluções, empréstimos, DRE, importações, conciliação, Excel e restauração de backup. O navegador valida login, navegação, cadastro, lançamento, pagamento e celular, salvando capturas em `artifacts/`.

O teste de navegador requer Chrome instalado; ajuste `CHROME_PATH` se necessário. Para outro PostgreSQL local, use `TEST_DATABASE_ADMIN_URL`; o teste de API usa a role local `bpo_app`, criada pelo Compose. `test:summary` valida conteúdo, fuso horário, proteção HTTP, concorrência e falhas de entrega sem enviar mensagens reais. Para incluir o teste de saldos e concorrência em PostgreSQL, defina `SUMMARY_TEST_DATABASE_ADMIN_URL` apontando para um banco **local** com permissão para criar bancos de teste e com a role `bpo_app` já preparada. O teste cria e remove um banco `ls_summary_test_*`. Não aponte testes para produção.
