const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function main() {
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'nexa-browser-'));
  const chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
    '--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
    '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
  ],{windowsHide:true,stdio:'ignore'});
  let socket;
  try {
    let port;
    for(let i=0;i<100;i++) {try{port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];break;}catch{await pause(100);}}
    assert.ok(port,'Chrome não iniciou');
    const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    let id=0;const pending=new Map(),errors=[];
    socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(m.error)p.reject(m.error);else p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params);};
    const send=(method,params={})=>new Promise((resolve,reject)=>{pending.set(++id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
    const evaluate=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value;
    const wait=async expression=>{for(let i=0;i<240;i++){if(await evaluate(expression))return;await pause(250);}throw new Error('Timeout: '+expression);};
    await send('Runtime.enable');await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await send('Page.navigate',{url:'http://127.0.0.1:18091/?v=postgres-1'});
    await wait("document.querySelector('.kpi .value') && document.querySelector('#auth-overlay').classList.contains('auth-hidden')");
    assert.equal(await evaluate("document.querySelectorAll('#company-filter option').length"),6);
    assert.ok(await evaluate("(()=>{const r=document.querySelector('#company-filter').getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.id==='company-filter';})()"),'Filtro de empresa visível e clicável');
    fs.mkdirSync(path.join(__dirname,'../artifacts'),{recursive:true});
    const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    fs.writeFileSync(path.join(__dirname,'../artifacts/painel-postgresql.png'),Buffer.from(shot.data,'base64'));
    for(const page of ['cash','dre','performance','receivables','payables']){
      await evaluate(`document.querySelector('[data-id="${page}"]').click()`);
      await wait("document.querySelector('h1')");
      if(['receivables','payables'].includes(page))await wait("document.querySelector('#next-page')");
      assert.ok(!(await evaluate("document.querySelector('#app').textContent")).includes('Internal server error'));
    }
    await evaluate("const c=document.querySelector('#title-category');c.value='Aluguel';c.dispatchEvent(new Event('change'))");
    await wait("document.querySelector('#title-results tbody tr td:nth-child(2)')?.textContent==='Aluguel'");
    assert.ok(await evaluate("Array.from(document.querySelectorAll('#title-results tbody tr')).every(r=>r.children[1].textContent==='Aluguel')"),'Filtro de categoria aplicado');
    await evaluate("document.querySelector('#title-search').value='zzzz-inexistente';document.querySelector('#title-filters').requestSubmit()");
    await wait("document.querySelector('#title-results').textContent.includes('0 títulos')");
    await evaluate("document.querySelector('[data-id=overview]').click();const s=document.querySelector('#company-filter');s.value=Array.from(s.options).find(o=>o.value.startsWith('company:')).value;s.dispatchEvent(new Event('change'))");
    await wait("document.querySelector('.kpi .value')");
    assert.equal(await evaluate("document.querySelectorAll('#unit-filter option').length"),2);
    await evaluate("document.querySelector('#from-month').value='2099-01';document.querySelector('#to-month').value='2099-02';document.querySelector('#apply-period').click()");
    await wait("document.querySelector('.kpi .value')");
    assert.ok((await evaluate("document.querySelector('.kpi .value').textContent")).includes('0,00'));
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    assert.ok(await evaluate('document.documentElement.scrollWidth <= 400'),'Layout móvel sem transbordamento');
    assert.deepEqual(errors,[],'Sem exceções JavaScript');
    console.log('OK: navegador, login local, seis telas, filtros, busca, vazio e layout móvel.');
  } finally {if(socket)socket.close();chrome.kill();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
