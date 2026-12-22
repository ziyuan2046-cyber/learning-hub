import { test } from 'node:test';
import assert from 'node:assert/strict';
import { denied, ownerA, ownerB, testDb } from './test-db.mjs';

test('SQL denies anonymous, unauthorised accounts and spoofed owner; revisions are atomic',async () => {
  const {db,rpc} = await testDb();
  try {
    await assert.rejects(rpc(null,ownerA), {code:'42501'});
    await assert.rejects(rpc(denied,denied),{code:'42501'});
    await assert.rejects(rpc(ownerB,ownerA,0,{}),{code:'42501'});
    await assert.rejects(rpc(ownerA,ownerA,0,{'other:key':'private'}),{code:'22023'});
    await assert.rejects(rpc(ownerA,ownerA,0,{'math-book':42}),{code:'22023'});
    await assert.rejects(db.transaction(async tx=>{await tx.exec('set local role authenticated');await tx.query('select * from study_sync_private.documents');}),{code:'42501'});
    assert.deepEqual(await rpc(ownerA,ownerA),{records:{},revision:0});
    assert.equal(await rpc(ownerA,ownerA,0,{'math-book':'g4-up'}),1);
    assert.deepEqual(await rpc(ownerB,ownerB),{records:{},revision:0});
    await assert.rejects(rpc(ownerB,ownerA),{code:'42501'});
    assert.equal(await rpc(ownerA,ownerA,0,{}),null);
    const versions = await Promise.all([rpc(ownerA,ownerA,1,{'math-book':'g5-up'}),rpc(ownerA,ownerA,1,{'math-book':'g6-up'})]);
    assert.equal(versions.filter(x=>x===2).length,1);
    assert.equal(versions.filter(x=>x===null).length,1);
    assert.equal((await rpc(ownerA,ownerA)).revision,2);
  } finally { await db.close(); }
});
