-- Schema mínimo isolado para testes locais de autenticação e conectores.
CREATE TYPE "UserKind" AS ENUM ('BPO_STAFF', 'CLIENT_USER');
CREATE TYPE "IntegrationSource" AS ENUM ('GOOGLE_SHEETS', 'OMIE', 'BLING', 'CONTA_AZUL', 'PDV', 'MANUAL');
CREATE TYPE "ConnectionStatus" AS ENUM ('PENDING', 'ACTIVE', 'ERROR', 'DISABLED');

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL DEFAULT '',
  kind "UserKind" NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE login_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  salt TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX login_codes_email_created_idx ON login_codes (email, "createdAt" DESC);
CREATE TABLE integration_connections (
  id TEXT PRIMARY KEY,
  "companyId" TEXT NOT NULL,
  source "IntegrationSource" NOT NULL,
  status "ConnectionStatus" NOT NULL DEFAULT 'PENDING',
  credentials BYTEA,
  "lastError" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("companyId", source)
);

INSERT INTO users (id, email, name, kind) VALUES
  ('bpo-local-001', 'bpo@example.test', 'Analista BPO Local', 'BPO_STAFF'),
  ('client-local-001', 'cliente@example.test', 'Cliente Local', 'CLIENT_USER');
