const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { Client, types } = require("pg");
types.setTypeParser(1082, (value) => value);
const tables = [
  "manager",
  "parties",
  "categories",
  "accounts",
  "entries",
  "movements",
  "settlements",
  "advance_applications",
  "entry_events",
  "statements",
  "matches",
  "monthly_costs",
  "targets",
  "audit",
  "backup_runs",
];
function encryptionKey() {
  const key = Buffer.from(process.env.BACKUP_ENCRYPTION_KEY || "", "base64");
  if (key.length !== 32)
    throw new Error("BACKUP_ENCRYPTION_KEY deve conter 32 bytes em base64.");
  return key;
}
function decrypt(buffer) {
  if (buffer.subarray(0, 4).toString() !== "LSB1")
    throw new Error("Formato de backup inválido.");
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    buffer.subarray(4, 16),
  );
  decipher.setAuthTag(buffer.subarray(16, 32));
  return JSON.parse(
    zlib
      .gunzipSync(
        Buffer.concat([decipher.update(buffer.subarray(32)), decipher.final()]),
      )
      .toString("utf8"),
  );
}
async function backup() {
  const url = process.env.BACKUP_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error("Defina BACKUP_DATABASE_URL ou DATABASE_URL.");
  if (!process.env.BACKUP_DIR)
    throw new Error(
      "Defina BACKUP_DIR com um destino independente e protegido.",
    );
  const key = encryptionKey(),
    client = new Client({ connectionString: url });
  await client.connect();
  try {
    const payload = {
      format: "LS-EMBALAGENS",
      version: 1,
      createdAt: new Date().toISOString(),
      tables: {},
    };
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    for (const name of tables) {
      const hasDate = (
        await client.query(
          "SELECT 1 FROM information_schema.columns WHERE table_schema='ls_finance' AND table_name=$1 AND column_name='created_at'",
          [name],
        )
      ).rowCount;
      payload.tables[name] = (
        await client.query(
          "SELECT * FROM ls_finance." +
            name +
            (hasDate ? " ORDER BY created_at,id" : ""),
        )
      ).rows;
    }
    await client.query("COMMIT");
    const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(payload))),
      iv = crypto.randomBytes(12),
      cipher = crypto.createCipheriv("aes-256-gcm", key, iv),
      encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]),
      output = Buffer.concat([
        Buffer.from("LSB1"),
        iv,
        cipher.getAuthTag(),
        encrypted,
      ]);
    const dir = path.resolve(process.env.BACKUP_DIR);
    fs.mkdirSync(dir, { recursive: true });
    const filename = path.join(
        dir,
        "ls-" + new Date().toISOString().replace(/[:.]/g, "-") + ".lsbackup",
      ),
      temp = filename + ".tmp";
    const fd = fs.openSync(temp, "wx", 0o600);
    try {
      fs.writeFileSync(fd, output);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, filename);
    const check = decrypt(fs.readFileSync(filename));
    if (check.createdAt !== payload.createdAt)
      throw new Error("Verificação do backup falhou.");
    const checksum = crypto.createHash("sha256").update(output).digest("hex");
    await client.query(
      "INSERT INTO ls_finance.backup_runs(id,checksum,destination) VALUES($1,$2,$3)",
      [crypto.randomUUID(), checksum, "Armazenamento externo configurado"],
    );
    console.log("Backup criptografado e verificado: " + filename);
    return filename;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await client.end();
  }
}
async function restore(filename) {
  if (process.env.LS_RESTORE_CONFIRM !== "LS_EMBALAGENS")
    throw new Error(
      "Defina LS_RESTORE_CONFIRM=LS_EMBALAGENS para restaurar em um banco vazio.",
    );
  const payload = decrypt(fs.readFileSync(path.resolve(filename)));
  if (payload.format !== "LS-EMBALAGENS" || payload.version !== 1)
    throw new Error("Backup incompatível.");
  if (!process.env.RESTORE_DATABASE_URL)
    throw new Error(
      "Defina RESTORE_DATABASE_URL para o banco de recuperação já migrado.",
    );
  const client = new Client({
    connectionString: process.env.RESTORE_DATABASE_URL,
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(7463822)");
    for (const table of tables)
      if (
        (await client.query("SELECT 1 FROM ls_finance." + table + " LIMIT 1"))
          .rowCount
      )
        throw new Error(
          "A restauração exige tabelas vazias. Nenhum dado existente será sobrescrito.",
        );
    for (const table of tables) {
      if (!Array.isArray(payload.tables[table]))
        throw new Error("Backup incompleto.");
      const columns = new Map(
        (
          await client.query(
            "SELECT column_name,data_type FROM information_schema.columns WHERE table_schema='ls_finance' AND table_name=$1",
            [table],
          )
        ).rows.map((r) => [r.column_name, r.data_type]),
      );
      for (const row of payload.tables[table]) {
        const keys = Object.keys(row);
        if (keys.some((key) => !columns.has(key)))
          throw new Error("Coluna incompatível no backup.");
        const values = keys.map((key) =>
          ["json", "jsonb"].includes(columns.get(key)) && row[key] !== null
            ? JSON.stringify(row[key])
            : row[key],
        );
        await client.query(
          "INSERT INTO ls_finance." +
            table +
            "(" +
            keys.map((k) => '"' + k + '"').join(",") +
            ") VALUES(" +
            keys.map((_, i) => "$" + (i + 1)).join(",") +
            ")",
          values,
        );
      }
    }
    await client.query("DELETE FROM ls_finance.sessions");
    await client.query("COMMIT");
    console.log(
      "Restauração concluída em banco vazio. Sessões anteriores não são restauradas.",
    );
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    await client.end();
  }
}
if (require.main === module) {
  (process.argv[2] === "restore" ? restore(process.argv[3]) : backup()).catch(
    (e) => {
      console.error(e.message);
      process.exitCode = 1;
    },
  );
}
module.exports = { backup, restore, decrypt, tables };
