-- Rodar após migration.sql, 02_rls_policies.sql e 03_membership_constraints.sql.
-- A API deve executar SET LOCAL app.current_user_id = '<id autenticado>' por transação.

CREATE TABLE IF NOT EXISTS login_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  salt TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS login_codes_email_created_idx ON login_codes (email, "createdAt" DESC);

DO $$ BEGIN
  CREATE TYPE "AccessPermission" AS ENUM ('READ', 'WRITE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS access_grants (
  id TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  "companyGroupId" TEXT REFERENCES company_groups(id) ON DELETE CASCADE,
  "companyId" TEXT REFERENCES companies(id) ON DELETE CASCADE,
  "businessUnitId" TEXT REFERENCES business_units(id) ON DELETE CASCADE,
  permission "AccessPermission" NOT NULL DEFAULT 'READ',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT access_grants_one_scope CHECK (num_nonnulls("companyGroupId", "companyId", "businessUnitId") = 1)
);
CREATE INDEX IF NOT EXISTS access_grants_user_idx ON access_grants ("userId");
CREATE UNIQUE INDEX IF NOT EXISTS access_grants_unique_scope
  ON access_grants ("userId", COALESCE("companyGroupId", ''), COALESCE("companyId", ''), COALESCE("businessUnitId", ''));

-- Mantém os acessos existentes e remove a limitação de cliente a uma empresa.
DROP INDEX IF EXISTS one_company_per_client_user;
INSERT INTO access_grants (id, "userId", "companyId", permission)
SELECT m.id, m."userId", m."companyId", CASE WHEN m."isInternalStaff" THEN 'WRITE'::"AccessPermission" ELSE 'READ'::"AccessPermission" END
FROM memberships m
ON CONFLICT DO NOTHING;

INSERT INTO access_grants (id, "userId", "companyGroupId", permission)
SELECT ga.id, ga."userId", ga."groupId", 'READ'::"AccessPermission"
FROM group_accesses ga
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION app_can_read_company(target_company_id text, target_business_unit_id text DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM access_grants ag
    LEFT JOIN companies c ON c.id = target_company_id
    WHERE ag."userId" = current_setting('app.current_user_id', true)
      AND (ag."companyGroupId" = c."groupId" OR ag."companyId" = target_company_id
           OR (target_business_unit_id IS NOT NULL AND ag."businessUnitId" = target_business_unit_id))
  )
$$;

CREATE OR REPLACE FUNCTION app_can_write_company(target_company_id text, target_business_unit_id text DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM access_grants ag
    JOIN users u ON u.id = ag."userId" AND u.kind = 'BPO_STAFF' AND u."isActive"
    LEFT JOIN companies c ON c.id = target_company_id
    WHERE ag."userId" = current_setting('app.current_user_id', true)
      AND ag.permission = 'WRITE'
      AND (ag."companyGroupId" = c."groupId" OR ag."companyId" = target_company_id
           OR (target_business_unit_id IS NOT NULL AND ag."businessUnitId" = target_business_unit_id))
  )
$$;

DO $$
DECLARE
  t text;
  unit_tables text[] := ARRAY['business_units', 'cost_centers', 'products', 'purchases', 'sales', 'wastes'];
  tenant_tables text[] := ARRAY[
    'integration_connections','sync_runs','raw_events','audit_logs','bank_accounts','financial_categories',
    'cost_centers','payables','payments','receivables','receipts','transactions','business_units',
    'sales_channels','payment_methods','products','ingredients','recipes','recipe_items','purchases',
    'purchase_items','sales','sale_items','sale_payments','deliveries','wastes'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_read ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_insert ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_update ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_delete ON %I', t);
    IF t = ANY(unit_tables) THEN
      IF t = 'business_units' THEN
        EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING (app_can_read_company("companyId", id))', t);
        EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK (app_can_write_company("companyId", id))', t);
        EXECUTE format('CREATE POLICY tenant_update ON %I FOR UPDATE USING (app_can_write_company("companyId", id)) WITH CHECK (app_can_write_company("companyId", id))', t);
        EXECUTE format('CREATE POLICY tenant_delete ON %I FOR DELETE USING (app_can_write_company("companyId", id))', t);
      ELSE
        EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING (app_can_read_company("companyId", "businessUnitId"))', t);
        EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK (app_can_write_company("companyId", "businessUnitId"))', t);
        EXECUTE format('CREATE POLICY tenant_update ON %I FOR UPDATE USING (app_can_write_company("companyId", "businessUnitId")) WITH CHECK (app_can_write_company("companyId", "businessUnitId"))', t);
        EXECUTE format('CREATE POLICY tenant_delete ON %I FOR DELETE USING (app_can_write_company("companyId", "businessUnitId"))', t);
      END IF;
    ELSE
      EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING (app_can_read_company("companyId"))', t);
      EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK (app_can_write_company("companyId"))', t);
      EXECUTE format('CREATE POLICY tenant_update ON %I FOR UPDATE USING (app_can_write_company("companyId")) WITH CHECK (app_can_write_company("companyId"))', t);
      EXECUTE format('CREATE POLICY tenant_delete ON %I FOR DELETE USING (app_can_write_company("companyId"))', t);
    END IF;
  END LOOP;
END $$;
