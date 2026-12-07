-- ============================================================================
-- Limita usuários CLIENT_USER (gestor da empresa-cliente) a UMA única
-- empresa. Usuários BPO_STAFF (analista interno do BPO) não têm esse limite.
-- Ver docs/architecture/adr-002-tipos-de-usuario.md
--
-- Prisma DSL não expressa unique index PARCIAL (com WHERE) nativamente —
-- por isso este constraint vive como SQL puro, rodado depois de
-- `prisma migrate deploy`, igual ao script de RLS.
-- ============================================================================

DROP INDEX IF EXISTS one_company_per_client_user;

CREATE UNIQUE INDEX one_company_per_client_user
  ON memberships ("userId")
  WHERE NOT "isInternalStaff";

-- Sanity check manual:
--   -- deve funcionar: mesmo client_user, mas seria uma 2a linha -> falha
--   INSERT INTO memberships (id, "companyId", "userId", role, "isInternalStaff")
--     VALUES ('test1', 'company_a', 'user_x', 'MEMBER', false);
--   INSERT INTO memberships (id, "companyId", "userId", role, "isInternalStaff")
--     VALUES ('test2', 'company_b', 'user_x', 'MEMBER', false);
--   -- ^ este segundo INSERT deve falhar com violação de unique index.
--
--   -- para bpo_staff, múltiplas linhas são permitidas normalmente:
--   INSERT INTO memberships (id, "companyId", "userId", role, "isInternalStaff")
--     VALUES ('test3', 'company_a', 'user_y', 'MEMBER', true);
--   INSERT INTO memberships (id, "companyId", "userId", role, "isInternalStaff")
--     VALUES ('test4', 'company_b', 'user_y', 'MEMBER', true);
--   -- ^ ambos devem funcionar.
