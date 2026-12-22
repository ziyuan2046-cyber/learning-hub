import { describeStudyKey, inspectLocalStudyData } from './legacy-inventory.mjs';
export const PAIRS='learning-hub:device-pair:v1';
export const MAX=850000;
const own=(obj,key)=>Object.hasOwn(obj,key);
const serial=value=>JSON.stringify(value,(_key,v)=>v && typeof v==='object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
const bytes=value=>new TextEncoder().encode(JSON.stringify(value)).length;
const isObj=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const equal=(a,b)=>serial(a)===serial(b);
const sets=new Set(['guoxue-favorites-v5','guoxue-read-v5','guoxue-history-v1','guoxue-memorized-v1']);
const objects=new Set(['guoxue-prefs-v5','guoxue-completed-days-v1']);
const rowKeys={
 'hanzi-error-book-v1':r=>[r.source,r.book,r.char,r.pinyin],
 'hanzi-recognition-v1':r=>[r.grade,r.term||'',r.char,r.pinyin?.trim().toLowerCase()],
};
export function scan(storage){
 return Object.fromEntries(inspectLocalStudyData(storage).records.map(({key,value})=>[key,value]));
}
const legalKey=key=>{const info=describeStudyKey(key);return info && info[1]!=='personal-text' && key.length<=150;};
function put(map,key,slot,value){map.set(JSON.stringify([key,...slot]),value);}
function getJson(raw){try{return JSON.parse(raw);}catch{throw new Error('有学习记录无法读取。本次同步未更改记录。');}}
export function flatten(raw){
 if(!isObj(raw)||bytes(raw)>MAX)throw new Error('学习记录格式不支持或超出传输容量。');
 const map=new Map();
 for(const [key,value] of Object.entries(raw)){
  if(!legalKey(key)||typeof value!=='string')throw new Error('收到不支持的学习记录。');
  if(sets.has(key)||key.startsWith('xiaoyuan:progress:')||own(rowKeys,key)){
   const rows=getJson(value);if(!Array.isArray(rows))throw new Error('学习记录列表格式不支持。');
   for(const row of rows){
    const typed=own(rowKeys,key); const slot=typed&&isObj(row)?rowKeys[key](row):[row];
    if(slot.some(v=>typeof v!=='string'&&typeof v!=='number'))throw new Error('学习记录编号格式不支持。');
    put(map,key,['array',JSON.stringify(slot)],row);
   }
  }else if(objects.has(key)){
   const obj=getJson(value);if(!isObj(obj))throw new Error('学习设置格式不支持。');
   for(const [id,row] of Object.entries(obj))put(map,key,['object',id],row);
  }else if(key==='waiyan-review-v1'){
   const obj=getJson(value);if(!isObj(obj))throw new Error('外研英语复习格式不支持。');
   for(const [book,state] of Object.entries(obj)){
    if(!/^g[1-6]-(up|down)$/.test(book)||!isObj(state)||!Array.isArray(state.entries))throw new Error('外研英语教材记录格式不支持。');
    for(const entry of state.entries){if(typeof entry?.id!=='string')throw new Error('外研英语复习编号格式不支持。');put(map,key,['entry',book,entry.id],entry);}
    for(const [k,v] of Object.entries(state))if(k!=='entries')put(map,key,['book',book,k],v);
   }
  }else put(map,key,['raw'],value);
 }
 if(map.size>10000)throw new Error('学习记录数量超出同步上限。');
 return map;
}
export function reconcile(left,right,leftBase=[],rightBase=[]){
 if(![leftBase,rightBase].every(arr=>Array.isArray(arr)&&arr.length<=15000&&arr.every(id=>typeof id==='string'&&id.length<=700)))throw new Error('无法读取上次同步记录。');
 const oldL=new Set(leftBase), oldR=new Set(rightBase), changes=[], conflicts=[];
 for(const id of [...new Set([...left.keys(),...right.keys()])].sort()){
  const l=left.get(id),r=right.get(id);
  if(equal(l,r)){changes.push({id,value:l});continue;}
  if(l===undefined&&!oldL.has(id)){changes.push({id,value:r});continue;}
  if(r===undefined&&!oldR.has(id)){changes.push({id,value:l});continue;}
  conflicts.push({id,left:l,right:r});
 }
 return {changes,conflicts};
}
export function resolve(plan,choices,left,right,baseline){
 const result=[new Map(left),new Map(right)], base=new Set(baseline);
 const apply=(id,value)=>{
  for(const side of result){if(value===undefined)side.delete(id);else side.set(id,value);}
  if(value===undefined)base.delete(id);else base.add(id);
 };
 // Remove records absent on both devices. Keep skipped conflicts unchanged on each side.
 for(const id of base)if(!left.has(id)&&!right.has(id))base.delete(id);
 for(const {id,value} of plan.changes)apply(id,value);
 for(const {id,left:l,right:r} of plan.conflicts){
  const choice=choices[id];
  if(choice==='left')apply(id,l);else if(choice==='right')apply(id,r);else if(choice!=='skip')throw new Error('请逐项选择处理方式。');
 }
 return {result,baseline:[...base].sort()};
}
const emptyFor=key=>key.startsWith('xiaoyuan:progress:')||sets.has(key)||own(rowKeys,key)?[]:Object.create(null);
export function rebuild(before,after,current){
 const changed=new Set();
 for(const id of new Set([...before.keys(),...after.keys()]))if(!equal(before.get(id),after.get(id)))changed.add(JSON.parse(id)[0]);
 const next={...current};
 const groups=new Map();
 for(const id of after.keys()){
  const parsed=JSON.parse(id); if(!changed.has(parsed[0]))continue;
  if(!groups.has(parsed[0]))groups.set(parsed[0],[]);
  groups.get(parsed[0]).push([parsed.slice(1),after.get(id)]);
 }
 for(const key of changed){
  const rows=groups.get(key)||[];
  if(rows.length===0 && !sets.has(key) && !own(rowKeys,key) && !objects.has(key) && key!=='waiyan-review-v1' && !key.startsWith('xiaoyuan:progress:')){delete next[key];continue;}
  if(rows[0]?.[0][0]==='raw'){next[key]=rows[0][1];continue;}
  const obj=emptyFor(key);
  for(const [[kind,id,field],value] of rows){
   if(kind==='array')obj.push(value);
   else if(kind==='object')obj[id]=value;
   else{
    obj[id]??=Object.assign(Object.create(null),{entries:[]});
    if(kind==='entry')obj[id].entries.push(value);else obj[id][field]=value;
   }
  }
  next[key]=JSON.stringify(obj);
 }
 if(bytes(next)>MAX)throw new Error('合并后的记录超过同步上限。');
 return next;
}
export function applyLocal(storage,expected,next,key,baseline){
 if(!equal(scan(storage),expected))throw new Error('本机记录有变化，请关闭课程页面后重新同步。');
 const touched=[];
 try{
  for(const k of new Set([...Object.keys(expected),...Object.keys(next)])){
   if(expected[k]===next[k])continue;
   touched.push([k,expected[k]]);
   if(own(next,k))storage.setItem(k,next[k]);else storage.removeItem(k);
  }
  storage.setItem(key,JSON.stringify(baseline));
 }catch{
  let restored=true;
  for(const [k,v] of touched.reverse()){try{if(v===undefined)storage.removeItem(k);else storage.setItem(k,v);}catch{restored=false;}}
  throw new Error(restored?'本机存储不足或不可用，原学习记录已保留。':'本机存储异常，未能完整写入，请检查后重试。');
 }
}
export const unchanged=(storage,expected)=>equal(scan(storage),expected);
