import { readFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import pg from 'pg';

const schema=await readFile(new URL('./schema.sql', import.meta.url),'utf8');

const postgres = client => ({
  async all(sql, ...args) {
    let parameter=0;
    const result=await client.query(sql.replaceAll('?',()=>'$'+(++parameter)),args);
    return result.rows;
  },
  async one(sql, ...args) { return (await this.all(sql,...args))[0]; },
  async exec(sql, ...args) { await this.all(sql,...args); },
});

export async function database({url, filename=resolve('data/butter.sqlite')} = {}) {
  if(url) {
    pg.types.setTypeParser(20, Number);
    const pool=new pg.Pool({connectionString:url,max:4,connectionTimeoutMillis:6000});
    pool.on('error', error=>console.error('Database pool:',error.code));
    await pool.query(schema);
    return {
      ...postgres(pool),
      async transaction(fn) {
        const client=await pool.connect();
        try {
          await client.query('BEGIN');
          const result=await fn(postgres(client));
          await client.query('COMMIT');
          return result;
        } catch(error) {
          await client.query('ROLLBACK');
          throw error;
        } finally { client.release(); }
      },
      close:()=>pool.end(),
    };
  }
  if(filename!==':memory:') await mkdir(dirname(filename),{recursive:true});
  const {DatabaseSync}=await import('node:sqlite');
  const local=new DatabaseSync(filename);
  local.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; '+schema);
  const sqlite={
    all:(sql,...args)=>local.prepare(sql).all(...args),
    one:(sql,...args)=>local.prepare(sql).get(...args),
    exec:(sql,...args)=>local.prepare(sql).run(...args),
  };
  let tail=Promise.resolve();
  const serialize=fn=>{
    const result=tail.then(fn);
    tail=result.catch(()=>{});
    return result;
  };
  return {
    all:(...args)=>serialize(()=>sqlite.all(...args)),
    one:(...args)=>serialize(()=>sqlite.one(...args)),
    exec:(...args)=>serialize(()=>sqlite.exec(...args)),
    transaction:fn=>serialize(async()=>{
      local.exec('BEGIN IMMEDIATE');
      try {
        const result=await fn(sqlite);
        local.exec('COMMIT');
        return result;
      } catch(error) {
        local.exec('ROLLBACK');
        throw error;
      }
    }),
    close:()=>serialize(()=>local.close()),
  };
}

