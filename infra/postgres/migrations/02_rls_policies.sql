-- ============================================================================
-- RLS setup — ver docs/architecture/adr-001-rls.md para a decisão completa.
--
-- Pré-requisito: as tabelas já existem (rodar DEPOIS de `prisma migrate deploy`
-- com a role `bpo_migrator`). Este script deve rodar como superuser ou como
-- `bpo_migrator` (dono das tabelas), nunca como `bpo_app`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ROLES
-- ----------------------------------------------------------------------------
-- bpo_migrator: dona das tabelas, roda `prisma migrate deploy`. Ignora RLS
-- por ser a dona (comportamento padrão do Postgres) — nunca usada em runtime.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'bpo_migrator') THEN
    CREATE ROLE bpo_migrator WITH LOGIN PASSWORD :'bpo_migrator_password' CREATEDB;
  END IF;
END $$;

-- bpo_app: runtime da API NestJS. Sujeita a RLS. Sem permissão de DDL.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'bpo_app') THEN
    CREATE ROLE bpo_app WITH LOGIN PASSWORD :'bpo_app_password' NOBYPASSRLS;
  END IF;
END $$;

-- bpo_transform: runtime do dbt. BYPASSRLS deliberado (processa todas as
-- empresas em lote para materializar STAGING/CORE/MARTS). Credenciais
-- restritas ao ambiente de orquestração do dbt — nunca à API.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'bpo_transform') THEN
    CREATE ROLE bpo_transform WITH LOGIN PASSWORD :'bpo_transform_password' BYPASSRLS;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. GRANTS explícitos para bpo_app (só DML, nunca DDL)
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO bpo_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bpo_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO bpo_app;

-- Garante que tabelas criadas em migrations futuras já saiam com o grant certo.
ALTER DEFAULT PRIVILEGES FOR ROLE bpo_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bpo_app;

GRANT USAGE ON SCHEMA public TO bpo_transform;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO bpo_transform;
ALTER DEFAULT PRIVILEGES FOR ROLE bpo_migrator IN SCHEMA public
  GRANT SELECT ON TABLES TO bpo_transform;

-- ----------------------------------------------------------------------------
-- 3. RLS por tabela
-- ----------------------------------------------------------------------------
-- Lista de tabelas tenant-scoped que carregam company_id diretamente.
-- Exclusão deliberada: companies, users, memberships (ver ADR-001, seção 4).
DO $$
DECLARE
  tenant_tables text[] := ARRAY[
    'integration_connections',
    'sync_runs',
    'raw_events',
    'audit_logs',
    'bank_accounts',
    'financial_categories',
    'cost_centers',
    'payables',
    'payments',
    'receivables',
    'receipts',
    'transactions',
    'business_units',
    'sales_channels',
    'payment_methods',
    'products',
    'ingredients',
    'recipes',
    'recipe_items',
    'purchases',
    'purchase_items',
    'sales',
    'sale_items',
    'sale_payments',
    'deliveries',
    'wastes'
  ];
  t text;
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    -- Habilita RLS e força mesmo para o dono da tabela em queries feitas
    -- fora do fluxo de migration (defesa extra; bpo_migrator normalmente
    -- só roda DDL, não SELECT/INSERT de negócio).
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);

    -- Remove a policy antes de recriar, para o script ser idempotente.
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);

    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING ("companyId" = current_setting(''app.current_company_id'', true))
         WITH CHECK ("companyId" = current_setting(''app.current_company_id'', true))',
      t
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 4. bpo_transform (dbt) precisa ver todas as empresas — BYPASSRLS já cobre
--    isso (role criada com BYPASSRLS acima). Nenhuma policy adicional é
--    necessária para essa role; ela nunca é impactada pelas policies criadas.
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- 5. Sanity check manual (rodar após aplicar, com a role bpo_app):
--
--   SET LOCAL app.current_company_id = 'algum_id_valido';
--   SELECT count(*) FROM sales;              -- só linhas dessa empresa
--
--   RESET app.current_company_id;
--   SELECT count(*) FROM sales;              -- deve retornar 0 (fail-closed)
-- ----------------------------------------------------------------------------
