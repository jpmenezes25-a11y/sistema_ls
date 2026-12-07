import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { Pool, PoolClient, PoolConfig, QueryResultRow, types } from "pg";
import { readFileSync } from "fs";
import { join } from "path";

types.setTypeParser(1082, (value) => value);

function connectionOptions(): PoolConfig {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return { connectionString };
  const url = new URL(connectionString);
  if (url.searchParams.get("sslmode") !== "verify-full" ||
      url.searchParams.get("sslrootcert") !== "infra/certs/supabase-root-2021.crt")
    return { connectionString };
  // Caminho estático para o rastreador da Vercel incluir a CA no pacote da API.
  const ca = readFileSync(join(__dirname, "../../infra/certs/supabase-root-2021.crt"), "utf8");
  url.searchParams.delete("sslmode");
  url.searchParams.delete("sslrootcert");
  return { connectionString: url.toString(), ssl: { ca, rejectUnauthorized: true } };
}

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool = new Pool({
    ...connectionOptions(),
    max: 1,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
    allowExitOnIdle: true,
  });

  constructor() {
    this.pool.on("error", (error: NodeJS.ErrnoException) => {
      console.error("Conexão PostgreSQL ociosa interrompida:", error.code ?? error.name);
    });
  }

  async query<T extends QueryResultRow>(text: string, values: unknown[] = []) {
    return this.pool.query<T>(text, values);
  }

  async transaction<T>(
    callback: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await callback(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
