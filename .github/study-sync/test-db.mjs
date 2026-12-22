import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
export const ownerA = '11111111-1111-4111-8111-111111111111';
export const ownerB = '22222222-2222-4222-8222-222222222222';
export const denied = '33333333-3333-4333-8333-333333333333';
export async function testDb() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; insert into auth.users(id) values ('${ownerA}'),('${ownerB}'),('${denied}');`);
  await db.exec(await readFile(new URL('./backend.sql',import.meta.url),'utf8'));
  await db.query('insert into study_sync_private.members(account_id) values ($1),($2)',[ownerA,ownerB]);
  const rpc = (account, requested, expected, records) => db.transaction(async tx => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[account??'']);
    await tx.exec(account ? 'set local role authenticated' : 'set local role anon');
    const result= await (expected === undefined ? tx.query('select public.study_sync_read($1) as value',[requested]) : tx.query('select public.study_sync_write($1,$2,$3::jsonb) as value',[requested,expected,JSON.stringify(records)]));
    return result.rows[0].value;
  });
  return {db,rpc};
}
