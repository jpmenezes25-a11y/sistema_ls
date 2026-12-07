const fs = require('node:fs');
const {parseEnv} = require('node:util');
const {randomBytes} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const {Client} = require('pg');

async function main() {
  const file='.env', original=fs.readFileSync(file,'utf8'),env=parseEnv(original);
  if(!env.MIGRATION_DATABASE_URL)throw new Error('Preencha MIGRATION_DATABASE_URL.');
  const adminUrl=new URL(env.MIGRATION_DATABASE_URL);
  const ref=new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split('.')[0];
  if(!/^[a-z0-9]+$/.test(ref)||!adminUrl.hostname.endsWith('.pooler.supabase.com')||adminUrl.port!=='5432'||decodeURIComponent(adminUrl.username)!=='postgres.'+ref)throw new Error('Confira o projeto e a conexão administrativa de sessão.');
  if(adminUrl.searchParams.get('sslmode')!=='verify-full')throw new Error('Configure a verificação SSL antes de preparar o banco.');
  const admin=new Client({connectionString:adminUrl.toString(),connectionTimeoutMillis:10000});
  await admin.connect();
  try {
    const existing=(await admin.query("SELECT 1 FROM pg_roles WHERE rolname='ls_api'")).rowCount;
    let appUrl;
    if(existing){
      appUrl=new URL(env.DATABASE_URL||'postgresql://invalid');
      if(decodeURIComponent(appUrl.username)!=='ls_api.'+ref)throw new Error('A role ls_api já existe. Informe sua conexão em DATABASE_URL; a senha existente não será alterada.');
      appUrl.hostname=adminUrl.hostname;appUrl.port='5432';appUrl.search=adminUrl.search;
    } else {
      appUrl=new URL(adminUrl);
      appUrl.username='ls_api.'+ref;
      appUrl.password=randomBytes(32).toString('hex');
    }
    const migration=spawnSync(process.execPath,['scripts/migrate.cjs'],{env:{...process.env,MIGRATION_DATABASE_URL:adminUrl.toString()},stdio:'inherit',windowsHide:true});
    if(migration.status!==0)throw new Error('Não foi possível aplicar as migrações.');
    await admin.query('BEGIN');
    try {
      if(!existing) {
        const command=(await admin.query("SELECT format('CREATE ROLE ls_api LOGIN PASSWORD %L', $1::text) AS command",[decodeURIComponent(appUrl.password)])).rows[0].command;
        await admin.query(command);
      }
      await admin.query('GRANT USAGE ON SCHEMA ls_finance TO ls_api');
      await admin.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ls_finance TO ls_api');
      await admin.query('REVOKE UPDATE, DELETE ON ls_finance.audit FROM ls_api');
      await admin.query('REVOKE ALL ON ls_finance.schema_migrations FROM ls_api');
      await admin.query('REVOKE DELETE ON ls_finance.daily_email_summaries FROM ls_api');
      await admin.query('COMMIT');
    }catch(error){await admin.query('ROLLBACK');throw error;}
    let content=original;
    for(const name of ['DATABASE_URL','DOCKER_DATABASE_URL']){
      const pattern=new RegExp('^\\s*'+name+'\\s*=[^\\r\\n]*','m');
      if(pattern.test(content))content=content.replace(pattern,()=>name+'='+appUrl.toString());
      else content+='\n'+name+'='+appUrl.toString()+'\n';
    }
    fs.writeFileSync(file,content,'utf8');
    const app=new Client({connectionString:appUrl.toString(),connectionTimeoutMillis:10000});
    try {
      await app.connect();
      const result=await app.query("SELECT current_user AS role, (SELECT count(*) FROM ls_finance.entries) AS entries, has_schema_privilege(current_user,'ls_finance','CREATE') AS can_create, has_table_privilege(current_user,'ls_finance.audit','DELETE') AS can_delete_audit");
      if(result.rows[0].can_create||result.rows[0].can_delete_audit)throw new Error('Permissões da aplicação mais amplas que o esperado.');
      console.log(JSON.stringify({supabase:'configured',applicationConnection:'ok',pooler:'session',port:5432,role:result.rows[0].role.split('.')[0],entries:Number(result.rows[0].entries),restrictedPrivileges:true}));
    }finally{await app.end().catch(()=>{});}
  }finally{await admin.end().catch(()=>{});}
}
main().catch(error=>{console.error('Configuração Supabase não concluída:',error.code||error.message);process.exitCode=1;});
