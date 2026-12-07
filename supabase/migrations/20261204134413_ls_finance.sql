-- LS Embalagens: esquema privado, independente do antigo painel de BPO.
-- Executar com a conexão administrativa; nunca expor este schema na Data API.
BEGIN;
CREATE SCHEMA IF NOT EXISTS ls_finance;
REVOKE ALL ON SCHEMA ls_finance FROM PUBLIC;
CREATE TABLE IF NOT EXISTS ls_finance.manager (
 id boolean PRIMARY KEY DEFAULT true CHECK(id), name text NOT NULL, email text NOT NULL,
 password_hash text NOT NULL, recovery_hash text NOT NULL, company_name text NOT NULL DEFAULT 'LS Embalagens',
 document text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ls_finance.sessions (
 token_hash text PRIMARY KEY, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ls_finance.login_attempts (
 key text PRIMARY KEY, attempts integer NOT NULL DEFAULT 0, started_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ls_finance.parties (
 id uuid PRIMARY KEY, name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 160),
 role text NOT NULL CHECK(role IN ('CLIENT','SUPPLIER','BOTH')), active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX IF NOT EXISTS parties_name_idx ON ls_finance.parties(lower(name));
CREATE TABLE IF NOT EXISTS ls_finance.categories (
 id uuid PRIMARY KEY, name text NOT NULL, direction text NOT NULL CHECK(direction IN ('IN','OUT')),
 group_name text NOT NULL CHECK(group_name IN ('REVENUE','DEDUCTION','OPERATING','FINANCIAL_IN','FINANCIAL_OUT','INVENTORY','PRODUCTION','ASSET','EQUITY','LIABILITY','OTHER')),
 active boolean NOT NULL DEFAULT true, UNIQUE(name,direction)
);
CREATE TABLE IF NOT EXISTS ls_finance.accounts (
 id uuid PRIMARY KEY, name text NOT NULL UNIQUE, bank text NOT NULL DEFAULT '',
 kind text NOT NULL CHECK(kind IN ('BANK','CASH','APPLICATION','CREDIT_CARD')),
 opening_date date NOT NULL, opening_balance bigint NOT NULL DEFAULT 0,
 active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS ls_finance.entries (
 id uuid PRIMARY KEY, direction text NOT NULL CHECK(direction IN ('IN','OUT')),
 party_id uuid NOT NULL REFERENCES ls_finance.parties(id), category_id uuid NOT NULL REFERENCES ls_finance.categories(id),
 description text NOT NULL, amount bigint NOT NULL CHECK(amount>0 AND amount<=9000000000000),
 competence date NOT NULL, due_date date NOT NULL,
 status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','CANCELED','RENEGOTIATED','LOST')),
 estimated boolean NOT NULL DEFAULT false, recognize_result boolean NOT NULL DEFAULT true,
 series_id uuid, installment integer NOT NULL DEFAULT 1, installment_count integer NOT NULL DEFAULT 1,
 source_id uuid REFERENCES ls_finance.entries(id), external_ref text UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS entries_due_idx ON ls_finance.entries(due_date,direction,status);
CREATE INDEX IF NOT EXISTS entries_competence_idx ON ls_finance.entries(competence,category_id);
CREATE INDEX IF NOT EXISTS entries_party_idx ON ls_finance.entries(party_id);
CREATE TABLE IF NOT EXISTS ls_finance.movements (
 id uuid PRIMARY KEY, account_id uuid NOT NULL REFERENCES ls_finance.accounts(id),
 amount bigint NOT NULL CHECK(amount<>0), date date NOT NULL, description text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('SETTLEMENT','TRANSFER','ADVANCE','ADJUSTMENT','REFUND')),
 party_id uuid REFERENCES ls_finance.parties(id), category_id uuid REFERENCES ls_finance.categories(id),
 method text NOT NULL DEFAULT 'TRANSFER' CHECK(method IN ('PIX','BOLETO','TRANSFER','CASH','CARD','CHECK','CREDIT')),
 transfer_id uuid, original_id uuid REFERENCES ls_finance.movements(id),
 reversed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS movements_account_date_idx ON ls_finance.movements(account_id,date);
CREATE TABLE IF NOT EXISTS ls_finance.settlements (
 id uuid PRIMARY KEY, movement_id uuid NOT NULL REFERENCES ls_finance.movements(id),
 entry_id uuid NOT NULL REFERENCES ls_finance.entries(id), principal bigint NOT NULL CHECK(principal>0),
 discount bigint NOT NULL DEFAULT 0 CHECK(discount>=0), interest bigint NOT NULL DEFAULT 0 CHECK(interest>=0),
 fine bigint NOT NULL DEFAULT 0 CHECK(fine>=0), fee bigint NOT NULL DEFAULT 0 CHECK(fee>=0),
 withheld bigint NOT NULL DEFAULT 0 CHECK(withheld>=0),
 CHECK(principal-discount-withheld+interest+fine+fee>0), UNIQUE(movement_id,entry_id)
);
CREATE INDEX IF NOT EXISTS settlements_entry_idx ON ls_finance.settlements(entry_id);
CREATE TABLE IF NOT EXISTS ls_finance.advance_applications (
 id uuid PRIMARY KEY, movement_id uuid NOT NULL REFERENCES ls_finance.movements(id),
 entry_id uuid NOT NULL REFERENCES ls_finance.entries(id), amount bigint NOT NULL CHECK(amount>0),
 date date NOT NULL, reversed_at timestamptz
);
CREATE INDEX IF NOT EXISTS advance_entry_idx ON ls_finance.advance_applications(entry_id);
CREATE INDEX IF NOT EXISTS advance_movement_idx ON ls_finance.advance_applications(movement_id);
CREATE TABLE IF NOT EXISTS ls_finance.entry_events (
 id uuid PRIMARY KEY, entry_id uuid NOT NULL REFERENCES ls_finance.entries(id),
 kind text NOT NULL CHECK(kind IN ('WRITE_OFF','COLLECTION')), amount bigint NOT NULL DEFAULT 0 CHECK(amount>=0),
 date date NOT NULL, note text NOT NULL, next_date date, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_entry_idx ON ls_finance.entry_events(entry_id);
CREATE TABLE IF NOT EXISTS ls_finance.statements (
 id uuid PRIMARY KEY, account_id uuid NOT NULL REFERENCES ls_finance.accounts(id),
 fingerprint text NOT NULL, date date NOT NULL, description text NOT NULL,
 amount bigint NOT NULL CHECK(amount<>0), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(account_id,fingerprint)
);
CREATE TABLE IF NOT EXISTS ls_finance.matches (
 id uuid PRIMARY KEY, statement_id uuid NOT NULL REFERENCES ls_finance.statements(id),
 movement_id uuid NOT NULL REFERENCES ls_finance.movements(id), amount bigint NOT NULL CHECK(amount>0),
 UNIQUE(statement_id,movement_id)
);
CREATE INDEX IF NOT EXISTS matches_movement_idx ON ls_finance.matches(movement_id);
CREATE TABLE IF NOT EXISTS ls_finance.monthly_costs (
 month date PRIMARY KEY CHECK(extract(day FROM month)=1), amount bigint NOT NULL CHECK(amount>=0), note text NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS ls_finance.targets (
 id uuid PRIMARY KEY, month date NOT NULL CHECK(extract(day FROM month)=1),
 category_id uuid REFERENCES ls_finance.categories(id), kind text NOT NULL CHECK(kind IN ('REVENUE','EXPENSE')),
 amount bigint NOT NULL CHECK(amount>=0)
);
CREATE UNIQUE INDEX IF NOT EXISTS targets_scope_idx ON ls_finance.targets(month,kind,coalesce(category_id,'00000000-0000-0000-0000-000000000000'::uuid));
CREATE TABLE IF NOT EXISTS ls_finance.audit (
 id uuid PRIMARY KEY, action text NOT NULL, entity text NOT NULL, entity_id text NOT NULL,
 before_data jsonb, after_data jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ls_finance.backup_runs (
 id uuid PRIMARY KEY, completed_at timestamptz NOT NULL DEFAULT now(), checksum text NOT NULL, destination text NOT NULL
);
-- Não são concedidas permissões a anon/authenticated/service_role. Somente a API acessa o schema.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='bpo_app') THEN
  GRANT USAGE ON SCHEMA ls_finance TO bpo_app;
  GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA ls_finance TO bpo_app;
  REVOKE UPDATE,DELETE ON ls_finance.audit FROM bpo_app;
 END IF;
END $$;
COMMIT;
