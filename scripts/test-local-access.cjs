const assert = require('node:assert/strict');
const { FinanceAuth, FinanceAuthController, localTestAccess } = require('../dist/finance/finance.auth');
async function main() {
  const original = { LS_TEST_ACCESS:process.env.LS_TEST_ACCESS, NODE_ENV:process.env.NODE_ENV, VERCEL:process.env.VERCEL };
  const auth = new FinanceAuth({ query:async()=>{throw new Error('O acesso de testes não deve consultar/criar credenciais.');} });
  const request = host => ({headers:{host}});
  try {
    process.env.LS_TEST_ACCESS='true';process.env.NODE_ENV='development';delete process.env.VERCEL;
    for(const host of ['localhost','localhost:18091','127.0.0.1:3000','[::1]:3000']) {
      assert.equal(localTestAccess(request(host)),true);
      await auth.check(request(host));
    }
    const status=await new FinanceAuthController(auth).status(request('localhost'));
    assert.equal(status.authenticated,true);assert.equal(status.testMode,true);assert.equal(status.manager.name,'Gestor de testes');
    for(const host of ['ls.example.com','localhost.example.com','192.168.1.10']) {
      assert.equal(localTestAccess(request(host)),false);
      await assert.rejects(auth.check(request(host)),error=>error.getStatus()===401);
    }
    process.env.NODE_ENV='production';
    assert.equal(localTestAccess(request('localhost')),false);
    await assert.rejects(auth.check(request('localhost')),error=>error.getStatus()===401);
    process.env.NODE_ENV='development';process.env.VERCEL='1';
    assert.equal(localTestAccess(request('localhost')),false);
    await assert.rejects(auth.check(request('localhost')),error=>error.getStatus()===401);
    delete process.env.VERCEL;process.env.LS_TEST_ACCESS='false';
    await assert.rejects(auth.check(request('localhost')),error=>error.getStatus()===401);
    console.log('OK: acesso direto local; sem cadastro; bloqueado em produção, Vercel e hosts externos.');
  } finally { for(const [key,value]of Object.entries(original)){if(value===undefined)delete process.env[key];else process.env[key]=value;} }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
