-- Executar via psql com a conexão administrativa e variável api_password fornecida
-- por canal seguro: \set api_password 'uma-senha-exclusiva-forte'
-- Não altera a senha de uma role existente.
SELECT format('CREATE ROLE ls_api LOGIN PASSWORD %L', :'api_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ls_api') \gexec
GRANT USAGE ON SCHEMA ls_finance TO ls_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ls_finance TO ls_api;
REVOKE UPDATE, DELETE ON ls_finance.audit FROM ls_api;
REVOKE ALL ON ls_finance.schema_migrations FROM ls_api;
REVOKE DELETE ON ls_finance.daily_email_summaries FROM ls_api;
-- No pooler do Supabase, o usuário desta role é ls_api.<project-ref>.
-- Não adicionar ls_finance aos schemas expostos pela Data API.
