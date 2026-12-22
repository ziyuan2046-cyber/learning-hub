export function recitationDay(date = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function restoreRecitation(ids, dates, aliases) {
  const memorized = new Set(Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []);
  const completedAt = new Map(Object.entries(dates && typeof dates === 'object' ? dates : {})
    .filter(([id, day]) => memorized.has(id) && typeof day === 'string' && (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day) || /^\d{4}-\d{2}-\d{2}T/.test(day) && Number.isFinite(Date.parse(day)))));
  for (const [previous, current] of Object.entries(aliases)) {
    if (!memorized.delete(previous)) continue;
    const day = completedAt.get(previous);
    completedAt.delete(previous);
    for (const id of current) {
      memorized.add(id);
      if (day && !completedAt.has(id)) completedAt.set(id, day);
    }
  }
  return {memorized, completedAt};
}

export function completionDay(stamp) {
  if (!stamp) return '';
  return stamp.length === 10 ? stamp : recitationDay(new Date(stamp));
}

// School year starts in September; upper and lower terms use the supplied fixed dates.
export function recitationTerm(schoolYear, volume) {
  const year = Number(schoolYear);
  if (!Number.isInteger(year) || !['上', '下'].includes(volume)) throw new TypeError('Invalid school term');
  const upper = volume === '上';
  const start = upper ? `${year}-09-01` : `${year + 1}-03-01`;
  const end = upper ? `${year + 1}-01-31` : `${year + 1}-07-31`;
  return {id: `${year}-${upper ? 'upper' : 'lower'}`, schoolYear: year, volume, start, end,
    label: `${year}—${year + 1}学年${upper ? '上学期' : '下学期'}`};
}

export function currentRecitationTerm(date = new Date()) {
  const month = date.getMonth() + 1;
  const schoolYear = date.getFullYear() - Number(month < 9);
  const grade = schoolYear - 2026 + 1;
  if (grade < 1 || grade > 6) return null;
  // Keep the preceding book visible during the February and August school breaks.
  return {...recitationTerm(schoolYear, month >= 3 && month <= 8 ? '下' : '上'), grade};
}

export function recitationTermStats(items, memorized, completedAt, term, date = new Date()) {
  if (!term) return {done: 0, remaining: 0};
  const today = recitationDay(date);
  let done = 0, remaining = 0;
  for (const item of items) {
    if (item.grade !== term.grade || item.volume !== term.volume) continue;
    if (memorized.has(item.id)) {
      const day = completionDay(completedAt.get(item.id));
      if (day >= term.start && day <= term.end && day <= today) done++;
    } else if (!item.optional) {
      remaining++;
    }
  }
  return {done, remaining};
}

export function completedRecitations(items, memorized, completedAt) {
  const itemById = new Map(items.map(item => [item.id, item]));
  const entries = [];
  for (const id of memorized) {
    const item = itemById.get(id);
    if (item) entries.push({item, stamp: completedAt.get(id) || ''});
  }
  // Keep insertion order within legacy dates, for which no exact time was recorded.
  return entries.reverse().sort((a, b) => {
    const byDay = completionDay(b.stamp).localeCompare(completionDay(a.stamp));
    return byDay || b.stamp.localeCompare(a.stamp);
  });
}
