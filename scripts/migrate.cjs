const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");
async function main() {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url)
    throw new Error(
      "Defina MIGRATION_DATABASE_URL com a conexão administrativa do banco correto.",
    );
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("CREATE SCHEMA IF NOT EXISTS ls_finance");
    await client.query("REVOKE ALL ON SCHEMA ls_finance FROM PUBLIC");
    await client.query(
      "CREATE TABLE IF NOT EXISTS ls_finance.schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    for (const name of fs
      .readdirSync(path.join(__dirname, "../supabase/migrations"))
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      if (
        (
          await client.query(
            "SELECT 1 FROM ls_finance.schema_migrations WHERE name=$1",
            [name],
          )
        ).rowCount
      )
        continue;
      await client.query(
        fs.readFileSync(
          path.join(__dirname, "../supabase/migrations", name),
          "utf8",
        ),
      );
      await client.query(
        "INSERT INTO ls_finance.schema_migrations(name) VALUES($1)",
        [name],
      );
      console.log("Aplicado: " + name);
    }
  } finally {
    await client.end();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
