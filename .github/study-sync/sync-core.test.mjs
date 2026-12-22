import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLocal, combine, planSync, readBaseline, readLocal, STATE_KEY } from './sync-core.mjs';
const dict = obj => Object.fromEntries(Object.entries(obj));
function storage(entries = {}) {const map = new Map(Object.entries(entries)); return { get length(){return map.size;}, key:i=>[...map.keys()][i]??null, getItem:k=>map.get(k)??null, setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k) };}
const math = 'math-book', hanzi = 'hanzi-error-book-v1', book = 'waiyan-book', guoxue = 'guoxue-favorites-v5';
test('new device pulls, original device sends without replacing other courses', () => {
  const local = storage({[math]:'g1-up',unrelated:'keep'});
  const cloud = { [hanzi]:'[]',[book]:'g2-down' };
  const target = combine(planSync(readLocal(local),cloud,readBaseline(local,'user-a').records),{});
  assert.deepEqual(dict(target),{[math]:'g1-up',...cloud});
  const fresh = storage();
  const before = readLocal(fresh);
  applyLocal(fresh,'user-a',before,combine(planSync(before,target,{}),{}));
  assert.equal(fresh.getItem(book),'g2-down');
  assert.equal(fresh.getItem('unrelated'),null);
  assert.equal(local.getItem('unrelated'),'keep');
});
test('a deletion remains deleted on an existing device and prompts on unknown stale data',()=>{
  const base = {[guoxue]:'[1]'};
  const deleted = planSync({},base,base);
  assert.deepEqual(dict(deleted.records),{[guoxue]:null});
  const updated = planSync(base,deleted.records,base);
  assert.deepEqual(dict(updated.records),{[guoxue]:null});
  assert.equal(planSync(base,deleted.records,{}).conflicts.length,1);
});
test('concurrent same-record updates require explicit choice; different records merge',()=>{
  const plan = planSync({[guoxue]:'[1,3]',[math]:'g4-up'},{[guoxue]:'[1,2]',[book]:'g4-down'},{[guoxue]:'[1]'});
  assert.deepEqual(plan.conflicts,[{key:guoxue,local:'[1,3]',cloud:'[1,2]'}]);
  assert.throws(()=>combine(plan,{}),/逐项/);
  assert.deepEqual(dict(combine(plan,{[guoxue]:'local'})),{[guoxue]:'[1,3]',[math]:'g4-up',[book]:'g4-down'});
});
test('binding blocks other account and does not persist personal notes or unrelated records',()=>{
  const local=storage({'guoxue-personal-text-v1:poem-1':'private',cookie:'else'});
  assert.deepEqual(dict(readLocal(local)),{});
  applyLocal(local,'a',readLocal(local),{});
  assert.throws(()=>readBaseline(local,'b'),/另一账号/);
  assert.throws(()=>applyLocal(local,'a',readLocal(local),{cookie:'other'}),/不支持/);
  assert.equal(local.getItem('cookie'),'else');
});
test('local changes while syncing are not overwritten, and failed storage restores previous records',()=>{
  const local=storage({[guoxue]:'[1]',[math]:'g1-up'});
  assert.throws(()=>applyLocal(local,'a',{}, {[guoxue]:'[2]'}),/有变化/);
  const write = local.setItem;
  local.setItem = (k,v) => { if (k===STATE_KEY) throw new Error('quota'); write(k,v); };
  assert.throws(()=>applyLocal(local,'a',readLocal(local),{[guoxue]:null,[math]:'g3-up'}),/无法保存/);
  assert.equal(local.getItem(guoxue),'[1]');
  assert.equal(local.getItem(math),'g1-up');
});
