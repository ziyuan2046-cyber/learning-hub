import { connect, random, validPair } from './peer-link.mjs';
import { PAIRS, scan, flatten, reconcile, resolve, rebuild, unchanged, applyLocal } from './core.mjs';
import { describeStudyKey } from './legacy-inventory.mjs';
const $=id=>document.getElementById(id);
const names={hanzi:'汉字',guoxue:'国学',waiyan:'外研英语',xiaoyuan:'小猿英语',math:'数学'};
const kinds={'wrong-answers':'错题',recognition:'识字记录',favorites:'收藏',read:'已读',history:'阅读历史',recitation:'背诵','recitation-dates':'背诵日期',preferences:'学习偏好',review:'复习记录','selected-book':'教材选择','reading-progress':'绘本进度','video-position':'视频位置'};
const text=notice=>$('status').textContent=notice;
const show=(view,notice)=>{for(const id of ['setup','waiting','paired','incoming','review'])$(id).hidden=id!==view;if(notice)text(notice);$('sync').disabled=!send||!!tx;$('retry').hidden=!!send||!!tx;$('forget').textContent=persisted?'解除本机配对':'取消配对';};
let pair, persisted=false, send, closeLink, tx, pairingTimer, timeout, epoch=0;
const baseKey=()=>`${PAIRS}:seen:${pair.role}:${pair.code}`;
function reset(){clearTimeout(timeout);tx=null;$('conflicts').replaceChildren();}
function stop(){epoch++;clearTimeout(pairingTimer);closeLink?.();closeLink=null;send=null;reset();}
function back(message){reset();show(persisted?'paired':'setup',message);}
function end(message){if(tx&&send){try{send({type:'cancel',id:tx.id});}catch{}}back(message);}
function expire(){clearTimeout(timeout);timeout=setTimeout(()=>end('本次同步超时，请重新发起并核对记录。'),300000);}
function item(id){
 const [key,type,part,field]=JSON.parse(id),[course,label]=describeStudyKey(key);
 let tag='';
 if(type==='array')tag=JSON.parse(part).filter(v=>typeof v==='string'&&v).join(' · ');
 if(type==='entry')tag=field?.replace(/^(word|sentence):/,'')??'';
 if(type==='object'||type==='book')tag=part??'';
 if(key.startsWith('xiaoyuan:video-position:')||key.startsWith('xiaoyuan:progress:'))tag=key.split(':').slice(2).join(':')+(tag?' · '+tag:'');
 return `${names[course]} · ${kinds[label]}${tag?' · '+tag.slice(0,95):''}`;
}
function valueText(v,id){
 if(v===undefined)return '已删除或无记录';
 if(JSON.parse(id)[0].startsWith('xiaoyuan:video-position:')&&Number.isFinite(Number(v))){const s=Math.max(0,Math.floor(Number(v)));return `${Math.floor(s/60)}分${s%60}秒`;}
 if(typeof v==='string'&&/^g[1-6]-(up|down)$/.test(v))return `${v[1]} 年级${v.endsWith('up')?'上':'下'}册`;
 if(v&&Array.isArray(v.types)){const labels={stroke:'笔顺',write:'写错',read:'读错'};return v.types.map(x=>labels[x]||x).join('、');}
 return (typeof v==='string'?v:JSON.stringify(v)).slice(0,210);
}
function fieldset(c,i){
 const field=document.createElement('fieldset'),legend=document.createElement('legend');legend.className='row-name';legend.textContent=item(c.id);field.append(legend);
 for(const [choice,title] of [['left','保留本机'],['right','保留对方设备'],['skip','本次跳过']]){
  const label=document.createElement('label'),input=document.createElement('input');input.type='radio';input.name=`option-${i}`;input.value=choice;input.required=true;input.checked=choice==='skip';
  const copy=document.createElement('span');copy.textContent=title;
  if(choice!=='skip'){const value=document.createElement('span');value.className='label-value';value.textContent=`（${valueText(c[choice],c.id)}）`;copy.append(value);}
  label.append(input,copy);field.append(label);
 }
 return field;
}
function snapshot(){return {raw:scan(localStorage),base:JSON.parse(localStorage.getItem(baseKey())||'[]')};}
function compare(left,right){
 const leftMap=flatten(left.raw),rightMap=flatten(right.raw),plan=reconcile(leftMap,rightMap,left.base,right.base);
 if(plan.conflicts.length>600)throw new Error('冲突太多，本次未同步。请先检查两台设备上的记录。');
 return {leftMap,rightMap,left,right,plan,seen:[...new Set([...left.base,...right.base])]};
}
function sendData(type,data={}){if(!send||!tx)throw new Error('两台设备已断开。');send({type,id:tx.id,...data});}
function review(){
 const {plan,leftMap,rightMap}=tx.comparison,newCount=plan.changes.filter(({id})=>!leftMap.has(id)||!rightMap.has(id)).length;
 $('summary').textContent=plan.conflicts.length?`有 ${plan.conflicts.length} 条记录需要确认`:'确认双向同步';
 $('detail').textContent=`${newCount} 条独有记录可以互补。相同记录自动跳过。${plan.conflicts.length?'冲突默认跳过，你可以逐条选择。':''}`;
 for(const [i,c] of plan.conflicts.entries())$('conflicts').append(fieldset(c,i));
 show('review','请确认本次同步。还没有修改记录。');
}
function resolved(c,choices,side){
 if(!choices||Array.isArray(choices)||typeof choices!=='object')throw new Error('选择格式不支持。');
 const {result,baseline}=resolve(c.plan,choices,c.leftMap,c.rightMap,c.seen);
 const before=side===0?c.leftMap:c.rightMap,current=side===0?c.left.raw:c.right.raw;
 return {current,next:rebuild(before,result[side],current),baseline};
}
const apply=r=>applyLocal(localStorage,r.current,r.next,baseKey(),r.baseline);
function receive(input){
 if(!input||typeof input.type!=='string'||!/^[a-f0-9]{24}$/.test(input.id))return;
 if(input.type==='offer'){
  if(tx){send?.({type:'busy',id:input.id});return;}
  tx={id:input.id,step:'incoming'};expire();show('incoming','已收到同步请求。');return;
 }
 if(!tx||tx.id!==input.id)return;
 try{switch(input.type){
  case 'busy':return back('对方设备正在处理另一个请求，稍后再试。');
  case 'cancel':return back(tx.step==='apply-sent'?'对方未确认结果，请重新同步核对。':'对方已取消，未更改本次记录。');
  case 'failed':return back(input.partial?'两台设备可能尚未一致，请再次同步核对。':'对方未能保存，请关闭课程页并检查存储后再试。');
  case 'snapshot':if(tx.step!=='offered')return;tx.comparison=compare(snapshot(),input.snapshot);tx.step='review';return review();
  case 'prepare':
   if(tx.step!=='accepted')return;
   tx.result=resolved(compare(input.snapshot,tx.snapshot),input.choices,1);
   if(!unchanged(localStorage,tx.result.current))throw new Error('本机记录有变化，请关闭课程页面后重新同步。');
   tx.step='prepared';text('两边已核对记录，等待确认写入…');return sendData('ready');
  case 'ready':
   if(tx.step!=='preparing')return;
   if(!unchanged(localStorage,tx.result.current))return end('本机记录有变化，请关闭课程页面后重新同步。');
   tx.step='apply-sent';text('正在写入两台设备…');return sendData('apply');
  case 'apply':
   if(tx.step!=='prepared')return;
   apply(tx.result);sendData('done');return back('本机已更新，已向对方发送确认。重新打开课程可看到新记录。');
  case 'done':
   if(tx.step!=='apply-sent')return;
   apply(tx.result);return back('双向同步完成。重新打开课程可看到新记录。');
 }}catch(error){
  const partial=tx.step==='apply-sent'||tx.step==='prepared';try{sendData('failed',{partial});}catch{}
  back(partial?`${error.message} 两台设备可能尚未一致，请再次同步核对。`:error.message);
 }
}
function wrap(fn){return async e=>{e.preventDefault();try{await fn(e);}catch(error){end(error.message||'操作暂未完成，请重试。');}};}
async function start(next,alreadySaved){
 stop();pair=next;persisted=alreadySaved;const current=epoch;
 if(alreadySaved)show('paired','正在寻找已配对的设备…');
 else{
  $('pair-code').value=next.code.match(/.{1,4}/g).join('-').toUpperCase();
  show(next.role==='host'?'waiting':'paired','正在连接设备…');
  pairingTimer=setTimeout(()=>{stop();pair=null;back('配对已超时，请重新生成配对码。');},300000);
 }
 const close=await connect(next,{
  status:message=>{if(current===epoch&&!send&&!tx)text(message);},
  ready:transport=>{
   if(current!==epoch)return;
   if(!persisted){try{localStorage.setItem(PAIRS,JSON.stringify(next));}catch{stop();back('浏览器存储不可用，无法记住配对。');return;}persisted=true;}
   clearTimeout(pairingTimer);$('pair-code').value='';send=transport;show('paired','另一台设备已连接。两边都可以发起同步。');
  },
  closed:()=>{if(current!==epoch)return;send=null;const had=!!tx;reset();if(persisted)show('paired',had?'连接中断，请重新打开同步页核对记录。':'等待另一台设备打开同步页…');},
  message:data=>current===epoch?receive(data):undefined,
 });
 if(current===epoch)closeLink=close;else close();
}
$('create').addEventListener('click',wrap(()=>start({role:'host',code:random()},false)));
$('join').addEventListener('submit',wrap(()=>{
 const code=$('code').value.toLowerCase().replace(/[\s-]/g,'');if(!/^[a-f0-9]{24}$/.test(code))throw new Error('请检查另一台设备上的配对码。');
 $('code').value='';return start({role:'guest',code},false);
}));
$('copy').addEventListener('click',wrap(async()=>{
 try{await navigator.clipboard.writeText($('pair-code').value);text('已复制配对码。仅分享给自己的另一台设备。');}
 catch{$('pair-code').select();text('请长按配对码选择“复制”。');}
}));
for(const id of ['retry','retry-waiting'])$(id).addEventListener('click',wrap(()=>{if(pair&&!tx)return start(pair,persisted);}));
$('cancel-pair').addEventListener('click',wrap(()=>{stop();pair=null;back('配对已取消。');}));
$('forget').addEventListener('click',wrap(()=>{
 if(!persisted){stop();pair=null;return back('配对已取消。');}
 if(tx||!window.confirm('解除本机配对？不会清除学习记录，下次需重新配对。'))return;
 localStorage.removeItem(baseKey());localStorage.removeItem(PAIRS);stop();pair=null;persisted=false;back('本机配对已解除。也可以在另一台设备解除。');
}));
$('sync').addEventListener('click',wrap(()=>{
 if(!send||tx)return;tx={id:random(),step:'offered'};expire();show('paired','已发出请求，等待另一台设备同意。');sendData('offer');
}));
$('accept').addEventListener('click',wrap(()=>{
 if(tx?.step!=='incoming')return;tx.snapshot=snapshot();flatten(tx.snapshot.raw);tx.step='accepted';show('paired','等待对方检查记录和确认结果…');sendData('snapshot',{snapshot:tx.snapshot});
}));
$('decline').addEventListener('click',wrap(()=>end('已拒绝同步，没有修改记录。')));
$('cancel-sync').addEventListener('click',wrap(()=>end('已取消同步，没有修改记录。')));
$('review').addEventListener('submit',wrap(e=>{
 if(tx?.step!=='review')return;
 const data=new FormData(e.currentTarget),{comparison}=tx,choices=Object.fromEntries(comparison.plan.conflicts.map(({id},i)=>[id,data.get(`option-${i}`)]));
 tx.result=resolved(comparison,choices,0);
 if(!unchanged(localStorage,tx.result.current))return end('本机记录有变化，请关闭课程页面后重新同步。');
 tx.step='preparing';show('paired','等待另一台设备确认可写入…');sendData('prepare',{snapshot:comparison.left,choices});
}));
window.addEventListener('pagehide',stop);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
window.addEventListener('storage',e=>{if(e.key===PAIRS&&!e.newValue&&persisted){stop();persisted=false;pair=null;back('本机配对已在其他页面解除。');}});
(async()=>{
 if(!globalThis.RTCPeerConnection||!crypto.subtle)return show(null,'此环境不支持设备连接。请用 Safari 或 Chrome 打开 HTTPS 学习空间。');
 let saved;try{saved=JSON.parse(localStorage.getItem(PAIRS)||'null');}catch{saved=null;}
 if(validPair(saved))await start(saved,true);else show('setup','首次配对：一台生成配对码，另一台输入。');
})().catch(()=>show(null,'浏览器存储不可用，未读取或改动任何学习记录。'));
