BEGIN;
-- Volumes antigos podem ter sido criados antes da habilitação de RLS.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['integration_connections','sync_runs','raw_events','audit_logs','bank_accounts','financial_categories','cost_centers','payables','payments','receivables','receipts','transactions','business_units','sales_channels','payment_methods','products','ingredients','recipes','recipe_items','purchases','purchase_items','sales','sale_items','sale_payments','deliveries','wastes'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS "tradeName" text;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED','CANCELED'));
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS "unitCost" numeric(14,4);
ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS "feeAmount" numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE payables ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE payables ADD COLUMN IF NOT EXISTS "businessUnitId" text REFERENCES business_units(id);
ALTER TABLE receivables ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE receivables ADD COLUMN IF NOT EXISTS "businessUnitId" text REFERENCES business_units(id);
ALTER TABLE receivables ADD COLUMN IF NOT EXISTS "netAmount" numeric(14,2);

-- As migrations locais são executadas por postgres, não por bpo_migrator.
GRANT SELECT, INSERT, UPDATE, DELETE ON login_codes TO bpo_app;
GRANT SELECT ON access_grants TO bpo_app;
GRANT USAGE ON SCHEMA public TO bpo_app;
GRANT SELECT ON users, companies, company_groups, business_units,
  sales, sale_items, sale_payments, financial_categories, payables, payments,
  receivables, receipts, purchases TO bpo_app;

-- As linhas de domínio fornecem o escopo da unidade; o usuário deve estar ativo.
CREATE OR REPLACE FUNCTION app_can_read_company(target_company_id text, target_business_unit_id text DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM access_grants ag
    JOIN users u ON u.id = ag."userId" AND u."isActive"
    JOIN companies c ON c.id = target_company_id AND c."isActive"
    WHERE ag."userId" = current_setting('app.current_user_id', true)
      AND (ag."companyGroupId" = c."groupId" OR ag."companyId" = c.id
        OR (target_business_unit_id IS NOT NULL AND ag."businessUnitId" = target_business_unit_id))
  )
$$;

DROP POLICY IF EXISTS tenant_read ON payables;
DROP POLICY IF EXISTS tenant_read ON financial_categories;
CREATE POLICY tenant_read ON financial_categories FOR SELECT USING (
  app_can_read_company("companyId") OR EXISTS (
    SELECT 1 FROM business_units b
    JOIN access_grants a ON a."businessUnitId"=b.id
    JOIN users u ON u.id=a."userId" AND u."isActive"
    WHERE b."companyId"=financial_categories."companyId"
      AND a."userId"=current_setting('app.current_user_id',true)
      AND app_can_read_company(b."companyId",b.id)
  )
);
CREATE POLICY tenant_read ON payables FOR SELECT USING (app_can_read_company("companyId", "businessUnitId"));
DROP POLICY IF EXISTS tenant_read ON receivables;
CREATE POLICY tenant_read ON receivables FOR SELECT USING (app_can_read_company("companyId", "businessUnitId"));
DROP POLICY IF EXISTS tenant_read ON sale_items;
CREATE POLICY tenant_read ON sale_items FOR SELECT USING (EXISTS (SELECT 1 FROM sales s WHERE s.id = "saleId" AND s."companyId" = sale_items."companyId"));
DROP POLICY IF EXISTS tenant_read ON sale_payments;
CREATE POLICY tenant_read ON sale_payments FOR SELECT USING (EXISTS (SELECT 1 FROM sales s WHERE s.id = "saleId" AND s."companyId" = sale_payments."companyId"));
DROP POLICY IF EXISTS tenant_read ON payments;
CREATE POLICY tenant_read ON payments FOR SELECT USING (EXISTS (SELECT 1 FROM payables p WHERE p.id = "payableId" AND p."companyId" = payments."companyId"));
DROP POLICY IF EXISTS tenant_read ON receipts;
CREATE POLICY tenant_read ON receipts FOR SELECT USING (EXISTS (SELECT 1 FROM receivables r WHERE r.id = "receivableId" AND r."companyId" = receipts."companyId"));

-- Subconsultas escalares avaliam as concessões uma vez por consulta, sem
-- executar um lookup de permissões para cada uma das milhares de vendas.
CREATE OR REPLACE FUNCTION app_read_company_ids() RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT coalesce(array_agg(DISTINCT c.id),ARRAY[]::text[])
  FROM access_grants a JOIN users u ON u.id=a."userId" AND u."isActive"
  JOIN companies c ON c."isActive" AND (a."companyId"=c.id OR a."companyGroupId"=c."groupId")
  WHERE a."userId"=current_setting('app.current_user_id',true)
$$;
CREATE OR REPLACE FUNCTION app_read_unit_ids() RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT coalesce(array_agg(DISTINCT b.id),ARRAY[]::text[])
  FROM access_grants a JOIN users u ON u.id=a."userId" AND u."isActive"
  JOIN business_units b ON b.id=a."businessUnitId" AND b."isActive"
  JOIN companies c ON c.id=b."companyId" AND c."isActive"
  WHERE a."userId"=current_setting('app.current_user_id',true)
$$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['sales','purchases','payables','receivables'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_read ON %I',t);
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING ("companyId"=ANY((SELECT app_read_company_ids())::text[]) OR "businessUnitId"=ANY((SELECT app_read_unit_ids())::text[]))',t);
  END LOOP;
END $$;
DROP POLICY IF EXISTS tenant_read ON business_units;
CREATE POLICY tenant_read ON business_units FOR SELECT USING (
  "companyId"=ANY((SELECT app_read_company_ids())::text[]) OR id=ANY((SELECT app_read_unit_ids())::text[])
);

CREATE INDEX IF NOT EXISTS sales_dashboard_idx ON sales ("companyId", "occurredAt");
CREATE INDEX IF NOT EXISTS payables_dashboard_idx ON payables ("companyId", "dueDate");
CREATE INDEX IF NOT EXISTS receivables_dashboard_idx ON receivables ("companyId", "dueDate");
CREATE INDEX IF NOT EXISTS payments_paid_idx ON payments ("companyId", "paidAt");
CREATE INDEX IF NOT EXISTS receipts_received_idx ON receipts ("companyId", "receivedAt");
COMMIT;
