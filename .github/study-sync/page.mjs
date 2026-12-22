import { createClient } from '@supabase/supabase-js';
import { describeStudyKey } from './legacy-inventory.mjs';
import { applyLocal, combine, parseRecords, planSync, readBaseline, readLocal, sameRecords } from './sync-core.mjs';

const $ = id => document.getElementById(id);
const forms = ['login', 'verification', 'account', 'review'];
const courseLabels = { hanzi:'汉字', guoxue:'国学', waiyan:'外研英语', xiaoyuan:'小猿英语', math:'数学' };
const kindLabels = {'wrong-answers':'错题本', recognition:'识字记录', favorites:'收藏', read:'已读', history:'浏览历史', recitation:'背诵', 'recitation-dates':'背诵日期', preferences:'学习偏好', review:'复习记录','selected-book':'教材选择','reading-progress':'绘本进度','video-position':'视频进度'};
let client, account, pendingEmail, draft, running = false;

function show(form, message) {
  for (const id of forms) $(id).hidden = id !== form;
  if (message !== undefined) $('status').textContent = message;
}
function setBusy(busy) {
  running = busy;
  for (const control of document.querySelectorAll('.panel button')) control.disabled = busy;
}
function asyncHandler(fn) {
  return event => {
    event.preventDefault();
    if (running) return;
    setBusy(true);
    Promise.resolve().then(fn).catch(error => {
      $('status').textContent = error.message || '操作失败，请稍后重试。';
    }).finally(() => setBusy(false));
  };
}
function readableError(error, fallback) {
  if (error?.code === '42501') return '当前账号尚未开通同步权限。';
  if (error?.status === 429) return '请求过于频繁，请稍后再试。';
  if (error?.status === 401) return '登录已失效，请退出后重新登录。';
  return fallback;
}
function timedFetch(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  const abort = () => controller.abort();
  if (options.signal?.aborted) abort();
  options.signal?.addEventListener('abort', abort, {once:true});
  return fetch(url, {...options, cache:'no-store', signal:controller.signal}).finally(() => {
    clearTimeout(timeout); options.signal?.removeEventListener('abort', abort);
  });
}
function statusForAccount(user, message = '手动同步进度、收藏和错题。') {
  account = user;
  $('account-label').textContent = user ? `已登录：${user.email ?? '学习空间账号'}` : '';
  show(user ? 'account' : 'login', user ? message : '先登录，同一账号可跨设备同步。');
}

$('login').addEventListener('submit', asyncHandler(async () => {
  const email = $('email').value.trim();
  const { error } = await client.auth.signInWithOtp({email,options:{shouldCreateUser:false}});
  if (error) throw new Error(readableError(error,'未能发送验证码。请检查网络，或确认邮箱已开通。'));
  pendingEmail = email;
  $('code').value = '';
  show('verification','验证码已发送，请检查收件箱或垃圾邮件。');
  $('code').focus();
}));
$('change-email').addEventListener('click', () => { pendingEmail = null; show('login','请输入已开通的邮箱。'); $('email').focus(); });
$('verification').addEventListener('submit', asyncHandler(async () => {
  if (!pendingEmail) throw new Error('请先发送验证码。');
  const { data,error } = await client.auth.verifyOtp({email:pendingEmail,token:$('code').value.trim(),type:'email'});
  if (error || !data.user) throw new Error(readableError(error,'验证码无效或已过期，请重试。'));
  pendingEmail = null;
  $('code').value = '';
  statusForAccount(data.user);
}));
$('signout').addEventListener('click', asyncHandler(async () => {
  const { error } = await client.auth.signOut({ scope:'local' });
  if (error) throw new Error('未能退出，请稍后重试。');
  draft = null;
  $('email').value = '';
  statusForAccount(null);
  $('status').textContent = '已退出账号，本机已有的学习记录仍保留。';
}));

async function loadCloud(owner) {
  const {data,error} = await client.rpc('study_sync_read',{owner});
  if (error) throw new Error(readableError(error,'无法读取云端记录，请检查网络后重试。'));
  if (!data || !Number.isSafeInteger(data.revision) || data.revision < 0) throw new Error('云端返回格式异常，本机没有更改。');
  return {revision:data.revision, records:parseRecords(data.records)};
}
function info(value) {
  if (value === null) return '无记录或已删除';
  try {
    const data = JSON.parse(value);
    if (Array.isArray(data)) return `${data.length} 条`;
    if (data && typeof data === 'object') return `${Object.keys(data).length} 项`;
  } catch { /* some courses store plain text */ }
  if (/^g[1-6]-(up|down)$/.test(value)) return `${value[1]} 年级${value.endsWith('up') ? '上' : '下'}册`;
  return '有记录';
}
function fieldset(item, i) {
  const field = document.createElement('fieldset');
  const legend = document.createElement('legend');
  const [course, kind] = describeStudyKey(item.key);
  legend.textContent = `${courseLabels[course]} · ${kindLabels[kind]}`;
  field.append(legend);
  for (const [side,title] of [['local','本机'],['cloud','云端']]) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio'; radio.name = `conflict-${i}`; radio.value = side; radio.required = true;
    label.append(radio, `${title}（${info(item[side])}）`); field.append(label);
  }
  return field;
}
function showReview(snapshot) {
  draft = snapshot;
  const n = draft.plan.conflicts.length;
  $('review-title').textContent = n ? '选择保留哪份记录' : '首次同步';
  $('review-description').textContent = n ? '这些记录在本机和云端不一致。请为每项选择保留本机或云端版本，其他记录照常同步。' : '确认与当前账号同步本机已有记录。云端已有的其他记录也会同步到本机。';
  $('conflicts').replaceChildren(...draft.plan.conflicts.map(fieldset));
  show('review','尚未更改本机或云端记录。');
}
async function finish(snapshot, decisions) {
  // Check the session again, without accepting stale actions prepared under another account.
  const session = await client.auth.getSession();
  if (session.error || snapshot.owner !== session.data?.session?.user?.id) throw new Error('登录已改变，未同步。请重新登录。');
  if (!sameRecords(readLocal(localStorage),snapshot.local)) throw new Error('本机学习记录有变化，未覆盖。请关闭课程后重试。');
  const cloud = await loadCloud(snapshot.owner);
  if (cloud.revision !== snapshot.cloud.revision) throw new Error('另一台设备刚同步，请重新点击同步。');
  const records = combine(snapshot.plan, decisions);
  if (!sameRecords(snapshot.cloud.records, records)) {
    const {data,error} = await client.rpc('study_sync_write',{owner:snapshot.owner,expected:snapshot.cloud.revision,incoming:records});
    if (error) throw new Error(readableError(error,'未能确认云端保存，请检查网络后重新同步。'));
    if (!Number.isSafeInteger(data)) throw new Error('另一台设备刚同步，请重新点击同步。');
  }
  applyLocal(localStorage,snapshot.owner,snapshot.local,records);
  $('conflicts').replaceChildren();
  draft = null;
  const total = Object.values(records).filter(value => value !== null).length;
  show('account',total ? '同步完成。重新打开课程即可继续学习。' : '同步完成，这个账号目前没有学习记录。');
}
$('sync').addEventListener('click', asyncHandler(async () => {
  if (!account) throw new Error('请先登录。');
  $('status').textContent = '正在检查两边的学习记录…';
  const owner = account.id;
  const base = readBaseline(localStorage,owner);
  const local = readLocal(localStorage);
  const cloud = await loadCloud(owner);
  const snapshot = {owner,local,cloud,plan:planSync(local,cloud.records,base.records)};
  if (snapshot.plan.conflicts.length || (base.first && Object.keys(local).length)) return showReview(snapshot);
  await finish(snapshot,{});
}));
$('review').addEventListener('submit', asyncHandler(async () => {
  if (!draft) throw new Error('请重新检查同步记录。');
  const choices = new FormData($('review'));
  const byKey = Object.fromEntries(draft.plan.conflicts.map((item,i) => [item.key,choices.get(`conflict-${i}`)]));
  try { await finish(draft,byKey); }
  catch (error) { draft = null; $('conflicts').replaceChildren(); show('account',error.message); }
}));
$('cancel').addEventListener('click', () => {
  draft = null; $('conflicts').replaceChildren(); show('account','已取消，没有更改学习记录。');
});
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

(async () => {
  const result = await timedFetch('./config.json');
  if (!result.ok) throw new Error('暂时无法加载同步设置，请稍后重试。');
  const config = await result.json();
  if (config.enabled !== true) return show(null,'云同步尚未开通。现有课程和本机学习记录不受影响。');
  const url = new URL(config.url);
  const production = url.protocol === 'https:' && /^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) && url.port === '';
  const local = location.hostname === '127.0.0.1' && url.origin === location.origin;
  if ((!production && !local) || url.pathname !== '/' || url.search || url.hash || url.username || url.password || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey)) throw new Error('云同步配置无效，未连接。');
  client = createClient(url.origin,config.publishableKey,{auth:{detectSessionInUrl:false,persistSession:true,storageKey:'learning-hub:supabase:auth:v1'},global:{fetch:timedFetch}});
  const {data,error} = await client.auth.getSession();
  if (error) throw new Error('无法确认登录状态，请刷新页面后重试。');
  statusForAccount(data.session?.user ?? null);
})().catch(error => show(null,error.message || '暂时无法打开同步。'));

