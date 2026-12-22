import {test} from 'node:test';import assert from 'node:assert/strict';
import {flatten,reconcile,resolve,rebuild,applyLocal,scan} from './core.mjs';
const guoxue='guoxue-favorites-v5', math='math-book', xyz='xiaoyuan:video-position:story', review='waiyan-review-v1';
function model(a,b,first=[],second=[]){const l=flatten(a),r=flatten(b),p=reconcile(l,r,first,second);return {p,finish(c={}){const v=resolve(p,c,l,r,[...first,...second]);return [rebuild(l,v.result[0],a),rebuild(r,v.result[1],b),v.baseline];}}}
test('disjoint entries merge across devices including within a single collection',()=>{
 const {p,finish}=model({[guoxue]:'["a","same"]',[math]:'g1-up'},{[guoxue]:'["b","same"]',[xyz]:'13'});
 assert.equal(p.conflicts.length,0);const [a,b]=finish();assert.deepEqual(JSON.parse(a[guoxue]).sort(),['a','b','same']);assert.deepEqual([...flatten(a)].sort(),[...flatten(b)].sort());
});
test('record conflicts let user choose one or skip; conflicts do not block nonoverlapping records',()=>{
 const {p,finish}=model({[math]:'g1-up'},{[math]:'g2-up',[xyz]:'13'});const id=p.conflicts[0].id;
 assert.throws(()=>finish(),/逐项/);
 let [a,b]=finish({[id]:'skip'});assert.deepEqual(a,{[math]:'g1-up',[xyz]:'13'});assert.equal(b[math],'g2-up');
 [a,b]=finish({[id]:'right'});assert.deepEqual([...flatten(a)].sort(),[...flatten(b)].sort());assert.equal(a[math],'g2-up');
});
test('deleted synced item conflicts instead of being restored silently',()=>{
 const [,,base]=model({[guoxue]:'["a","b"]'},{}).finish();
 const {p,finish}=model({[guoxue]:'["a"]'},{[guoxue]:'["a","b"]'},base,base);
 assert.equal(p.conflicts.length,1);assert.equal(p.conflicts[0].left,undefined);
 const [a,b]=finish({[p.conflicts[0].id]:'left'});assert.deepEqual([...flatten(a)].sort(),[...flatten(b)].sort());assert.equal(b[guoxue],'["a"]');
});
test('English review unions individual word records in the same book',()=>{
 const shape=ids=>JSON.stringify({'g1-up':{entries:ids.map(id=>({id,kind:'word',en:id,zh:'词'})),attempts:2}});
 const {p,finish}=model({[review]:shape(['cat'])},{[review]:shape(['dog'])});assert.equal(p.conflicts.length,0);
 const [a,b]=finish();assert.deepEqual([...flatten(a)].sort(),[...flatten(b)].sort());assert.deepEqual(JSON.parse(b[review])['g1-up'].entries.map(x=>x.id).sort(),['cat','dog']);
});
test('invalid fields, unsupported records and unexpected local changes are rejected',()=>{
 assert.throws(()=>flatten({'auth-token':'secret'}),/不支持/);assert.throws(()=>flatten({'guoxue-personal-text-v1:test':'private'}),/不支持/);
 const s=new Map([[math,'g1-up'],['auth-token','keep']]);const store={get length(){return s.size},key:i=>[...s.keys()][i],getItem:k=>s.get(k)??null,setItem:(k,v)=>{if(k==='base')throw Error('quota');s.set(k,v)},removeItem:k=>s.delete(k)};
 assert.throws(()=>applyLocal(store,{}, {[math]:'g2-up'},'base',[]),/有变化/);
 assert.throws(()=>applyLocal(store,scan(store), {[math]:'g2-up'},'base',[]),/原学习记录已保留/);
 assert.equal(s.get(math),'g1-up');assert.equal(s.get('auth-token'),'keep');
});

