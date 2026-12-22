import { describeStudyKey, inspectLocalStudyData } from './legacy-inventory.mjs';

export const STATE_KEY = 'learning-hub:manual-sync:v1';
const has = (obj, key) => Object.hasOwn(obj, key);
const maxBytes = 800_000;

export function parseRecords(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('记录格式无效。');
  const records = Object.create(null);
  for (const [key, raw] of Object.entries(value)) {
    const info = describeStudyKey(key);
    if (!info || info[1] === 'personal-text' || key.length > 150 || (typeof raw !== 'string' && raw !== null)) throw new Error('包含不支持的学习记录，未应用更改。');
    records[key] = raw;
  }
  if (new TextEncoder().encode(JSON.stringify(records)).length > maxBytes) throw new Error('学习记录超过当前同步容量，未应用更改。');
  return records;
}

export function readLocal(storage) {
  const { records } = inspectLocalStudyData(storage);
  return parseRecords(Object.fromEntries(records.map(({ key, value }) => [key, value])));
}

export function readBaseline(storage, owner) {
  const raw = storage.getItem(STATE_KEY);
  if (raw === null) return { owner, records: Object.create(null), first: true };
  const state = JSON.parse(raw);
  if (!state || state.owner !== owner) throw new Error('这个浏览器已有另一账号的学习记录。为避免混用，请换一个浏览器或独立浏览器配置登录。');
  return { owner, records: parseRecords(state.records), first: false };
}

export function planSync(local, cloud, base) {
  const records = Object.create(null);
  const conflicts = [];
  const keys = new Set([...Object.keys(local), ...Object.keys(cloud), ...Object.keys(base)]);
  for (const key of [...keys].sort()) {
    const before = has(base, key) ? base[key] : undefined;
    const here = has(local, key) ? local[key] : before === undefined ? undefined : null;
    const there = has(cloud, key) ? cloud[key] : undefined;
    let chosen;
    if (here === there || there === before) chosen = here;
    else if (here === before) chosen = there;
    else { conflicts.push({ key, local: here ?? null, cloud: there ?? null }); continue; }
    if (chosen !== undefined) records[key] = chosen;
  }
  return { records, conflicts };
}

export function combine(plan, decisions) {
  const target = Object.assign(Object.create(null), plan.records);
  for (const item of plan.conflicts) {
    const side = decisions[item.key];
    if (side !== 'local' && side !== 'cloud') throw new Error('请逐项选择要保留的版本。');
    target[item.key] = item[side];
  }
  return parseRecords(target);
}

export function sameRecords(left, right) {
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => has(right,key) && left[key] === right[key]);
}

export function applyLocal(storage, owner, expected, records) {
  records = parseRecords(records);
  if (!sameRecords(readLocal(storage), expected)) throw new Error('同步期间本机记录有变化，请关闭其他课程页面后重试。');
  const touched = [];
  try {
    for (const [key, value] of Object.entries(records)) {
      const old = storage.getItem(key);
      if (old === value) continue;
      touched.push([key, old]);
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
    }
    storage.setItem(STATE_KEY, JSON.stringify({ owner, records }));
  } catch (error) {
    // Restore previous values if a storage operation fails (e.g. quota/storage blocked).
    let restored = true;
    for (const [key, old] of touched.reverse()) {
      try { if (old === null) storage.removeItem(key); else storage.setItem(key, old); }
      catch { restored = false; }
    }
    throw new Error(restored ? '本机无法保存，已尝试保留原记录。请检查浏览器存储后重试。' : '本机存储异常，部分记录可能未应用。请不要清除数据，恢复存储后再同步。', {cause:error});
  }
}
