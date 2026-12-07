const fs = require("node:fs");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const file = path.join(__dirname, "../.env");
let env = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
if (!/^LS_SETUP_TOKEN=\S+/m.test(env)) {
  env = env.replace(/^LS_SETUP_TOKEN=.*(?:\r?\n|$)/m, "");
  env += "\nLS_SETUP_TOKEN=" + randomBytes(24).toString("hex") + "\n";
  fs.writeFileSync(file, env);
  console.log("Código de ativação gerado em .env (LS_SETUP_TOKEN).");
} else console.log("Código de ativação existente preservado.");
if (!/^BACKUP_ENCRYPTION_KEY=\S+/m.test(env)) {
  env = env.replace(/^BACKUP_ENCRYPTION_KEY=.*(?:\r?\n|$)/m, "");
  env += "BACKUP_ENCRYPTION_KEY=" + randomBytes(32).toString("base64") + "\n";
  fs.writeFileSync(file, env);
  console.log(
    "Chave local de backup gerada. Guarde uma cópia fora deste computador.",
  );
}
if (!/^DATABASE_URL=/m.test(env)) {
  env +=
    "DATABASE_URL=postgresql://bpo_app:local-bpo-password@127.0.0.1:5433/bpo\nMIGRATION_DATABASE_URL=postgresql://postgres:local-postgres-password@127.0.0.1:5433/bpo\n";
  fs.writeFileSync(file, env);
}
if (!/^CRON_SECRET=\S+/m.test(env)) {
  env = env.replace(/^CRON_SECRET=.*(?:\r?\n|$)/m, "");
  env += "\nCRON_SECRET=" + randomBytes(32).toString("hex") + "\n";
  fs.writeFileSync(file, env);
  console.log("Segredo do agendador gerado em .env; segredos existentes preservados.");
}
