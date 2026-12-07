const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function run({ url, email, password }) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ls-browser-"));
  const chrome = spawn(
    process.env.CHROME_PATH ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profile,
      "about:blank",
    ],
    { windowsHide: true, stdio: "ignore" },
  );
  let socket;
  try {
    let port;
    for (let i = 0; i < 100; i++) {
      try {
        port = fs
          .readFileSync(path.join(profile, "DevToolsActivePort"), "utf8")
          .split("\n")[0];
        break;
      } catch {
        await pause(100);
      }
    }
    assert.ok(port, "Chrome não iniciou");
    const targets = await (
      await fetch("http://127.0.0.1:" + port + "/json/list")
    ).json();
    socket = new WebSocket(
      targets.find((t) => t.type === "page").webSocketDebuggerUrl,
    );
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    let id = 0;
    const pending = new Map(),
      errors = [];
    socket.onmessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.id) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        m.error ? p.reject(m.error) : p.resolve(m.result);
      } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params);
    };
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        pending.set(++id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    const evaluate = async (expression) => {
      const result = await send("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (result.exceptionDetails)
        throw new Error(
          result.exceptionDetails.text + ": " + result.result.description,
        );
      return result.result.value;
    };
    const wait = async (expression) => {
      for (let i = 0; i < 180; i++) {
        if (await evaluate(expression)) return;
        await pause(150);
      }
      throw new Error("Timeout: " + expression);
    };
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await wait("document.querySelector('#login-form')");
    await evaluate(
      `document.querySelector('[name=email]').value=${JSON.stringify(email)};document.querySelector('[name=password]').value=${JSON.stringify(password)};document.querySelector('#login-form').requestSubmit()`,
    );
    await wait(
      "!document.querySelector('#workspace').hidden && document.querySelector('.kpi .value')",
    );
    assert.equal(
      await evaluate("document.title"),
      "LS Embalagens | Financeiro",
    );
    assert.equal(
      await evaluate("document.querySelectorAll('#nav [data-page]').length"),
      12,
    );
    const artifacts = path.join(__dirname, "../artifacts");
    fs.mkdirSync(artifacts, { recursive: true });
    const screenshot = async (name) => {
      const shot = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      fs.writeFileSync(
        path.join(artifacts, name),
        Buffer.from(shot.data, "base64"),
      );
    };
    await screenshot("ls-dashboard-desktop.png");
    for (const page of [
      "cash",
      "payables",
      "receivables",
      "dre",
      "performance",
      "accounts",
      "parties",
      "categories",
      "reconciliation",
      "imports",
      "settings",
    ]) {
      await evaluate(`document.querySelector('[data-page="${page}"]').click()`);
      await wait("document.querySelector('#app h1')");
      assert.ok(
        !(
          await evaluate("document.querySelector('#app').textContent")
        ).includes("undefined"),
      );
    }
    await evaluate(
      "document.querySelector('[data-page=accounts]').click();document.querySelector('[data-action=account]').click()",
    );
    await wait("document.querySelector('#modal').open");
    await evaluate(
      "var f=document.querySelector('#modal-form');f.elements.name.value='Conta criada no navegador';f.elements.openingBalance.value='125.50';f.requestSubmit()",
    );
    await wait(
      "!document.querySelector('#modal').open && document.querySelector('#app').textContent.includes('Conta criada no navegador')",
    );
    await evaluate(
      "document.querySelector('[data-page=payables]').click();document.querySelector('[data-action=new-entry]').click()",
    );
    await wait("document.querySelector('#modal-form [name=amount]')");
    await evaluate(
      "var f=document.querySelector('#modal-form');f.elements.partyId.selectedIndex=1;f.elements.categoryId.value=Array.from(f.elements.categoryId.options).find(o=>o.text==='Aluguel').value;f.elements.description.value='Despesa pelo navegador';f.elements.amount.value='87.65';f.requestSubmit()",
    );
    await wait("!document.querySelector('#modal').open");
    await evaluate(
      "var f=document.querySelector('#filters');f.elements.query.value='Despesa pelo navegador';f.requestSubmit()",
    );
    await wait(
      "document.querySelector('#app tbody')?.textContent.includes('Despesa pelo navegador')",
    );
    await evaluate(
      "document.querySelector('#app [data-action=settle]').click()",
    );
    await wait("document.querySelector('#modal-form [name=accountId]')");
    await evaluate(
      "var f=document.querySelector('#modal-form');f.elements.accountId.selectedIndex=1;f.requestSubmit()",
    );
    await wait("!document.querySelector('#modal').open");
    assert.ok(
      await evaluate(
        "document.querySelector('#app tbody').textContent.includes('Liquidado')",
      ),
    );
    await evaluate("document.querySelector('[data-page=overview]').click()");
    await send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    assert.ok(
      await evaluate("document.documentElement.scrollWidth<=390"),
      "Sem transbordamento no celular",
    );
    await screenshot("ls-dashboard-mobile.png");
    await evaluate("document.querySelector('#mobile-menu').click()");
    assert.equal(
      await evaluate(
        "document.querySelector('#mobile-menu').getAttribute('aria-expanded')",
      ),
      "true",
    );
    await evaluate("document.querySelector('[data-page=payables]').click()");
    assert.ok(
      await evaluate("document.documentElement.scrollWidth<=390"),
      "Tabela com rolagem própria no celular",
    );
    await screenshot("ls-payables-mobile.png");
    assert.deepEqual(errors, [], "Sem exceções de JavaScript");
    console.log(
      "OK: navegador, login, 12 telas, cadastro, lançamento, pagamento e layout móvel.",
    );
  } finally {
    if (socket) socket.close();
    chrome.kill();
  }
}
module.exports = { run };
if (require.main === module) {
  if (
    !process.env.TEST_BASE_URL ||
    !process.env.TEST_EMAIL ||
    !process.env.TEST_PASSWORD
  )
    throw new Error(
      "Use npm run test:finance -- --browser para testar em banco isolado.",
    );
  run({
    url: process.env.TEST_BASE_URL,
    email: process.env.TEST_EMAIL,
    password: process.env.TEST_PASSWORD,
  }).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
