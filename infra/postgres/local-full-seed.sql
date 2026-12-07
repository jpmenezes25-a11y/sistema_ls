INSERT INTO company_groups (id, name, "updatedAt")
VALUES ('group-local-001', 'Grupo Local de Teste', now());

INSERT INTO companies (id, name, document, "groupId", "updatedAt")
VALUES
  ('company-local-001', 'Empresa Matriz Local', '00000000000191', 'group-local-001', now()),
  ('company-local-002', 'Empresa Filial Local', '00000000000272', 'group-local-001', now());

INSERT INTO business_units (id, "companyId", name, "updatedAt")
VALUES
  ('unit-local-001', 'company-local-001', 'Unidade Matriz', now()),
  ('unit-local-002', 'company-local-001', 'Unidade Centro', now()),
  ('unit-local-003', 'company-local-002', 'Unidade Filial', now());

INSERT INTO users (id, email, name, "passwordHash", kind, "updatedAt")
VALUES
  ('bpo-local-001', 'bpo@example.test', 'Analista BPO Local', '', 'BPO_STAFF', now()),
  ('client-local-001', 'cliente@example.test', 'Cliente Local', '', 'CLIENT_USER', now());

INSERT INTO memberships (id, "companyId", "userId", role, "isInternalStaff")
VALUES ('membership-local-bpo', 'company-local-001', 'bpo-local-001', 'ADMIN', true);

INSERT INTO group_accesses (id, "groupId", "userId")
VALUES ('group-access-local-client', 'group-local-001', 'client-local-001');

INSERT INTO access_grants (id, "userId", "companyId", permission)
VALUES ('grant-local-bpo', 'bpo-local-001', 'company-local-001', 'WRITE');

INSERT INTO access_grants (id, "userId", "companyGroupId", permission)
VALUES ('grant-local-client', 'client-local-001', 'group-local-001', 'READ');
