const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "public");
fs.mkdirSync(output, { recursive: true });
for (const name of [
  "index.html",
  "app.js",
  "styles.css",
  "finance-engine.js",
  "favicon.svg",
])
  fs.copyFileSync(path.join(root, name), path.join(output, name));
console.log("Interface LS Embalagens preparada em public/.");
