// Read-only migration inventory for the records used by the five published courses.
// Deliberately excludes session data, tokens, browser caches and other projects' keys.
const rules = new Map([
  ['hanzi-error-book-v1', ['hanzi', 'wrong-answers']],
  ['hanzi-recognition-v1', ['hanzi', 'recognition']],
  ['guoxue-favorites-v5', ['guoxue', 'favorites']],
  ['guoxue-read-v5', ['guoxue', 'read']],
  ['guoxue-history-v1', ['guoxue', 'history']],
  ['guoxue-memorized-v1', ['guoxue', 'recitation']],
  ['guoxue-completed-days-v1', ['guoxue', 'recitation-dates']],
  ['guoxue-prefs-v5', ['guoxue', 'preferences']],
  ['waiyan-review-v1', ['waiyan', 'review']],
  ['waiyan-book', ['waiyan', 'selected-book']],
  ['xiaoyuan:show-chinese', ['xiaoyuan', 'preferences']],
  ['xiaoyuan:media-show-chinese', ['xiaoyuan', 'preferences']],
  ['math-book', ['math', 'selected-book']],
]);
const prefixes = [
  ['xiaoyuan:progress:', ['xiaoyuan', 'reading-progress']],
  ['xiaoyuan:video-position:', ['xiaoyuan', 'video-position']],
  ['guoxue-personal-text-v1:', ['guoxue', 'personal-text']],
];

export function describeStudyKey(key) {
  if (typeof key !== 'string') return undefined;
  return rules.get(key) ?? prefixes.find(([prefix]) => key.startsWith(prefix) && key.length > prefix.length)?.[1];
}

export function inspectLocalStudyData(storage, { includePersonalText = false } = {}) {
  const records = [];
  const omitted = [];
  const keys = new Set(rules.keys());
  for (let i = 0, length = storage.length; i < length; i += 1) {
    const key = storage.key(i);
    if (typeof key === 'string' && prefixes.some(([prefix]) => key.startsWith(prefix) && key.length > prefix.length)) keys.add(key);
  }
  for (const key of [...keys].sort()) {
    const match = describeStudyKey(key);
    if (!match) continue;
    const value = storage.getItem(key);
    if (value === null) continue;
    const [course, kind] = match;
    if (kind === 'personal-text' && !includePersonalText) {
      omitted.push({ course, kind });
    } else {
      // Keep the original string intact for each course's own validation and merge.
      records.push({ course, kind, key, value });
    }
  }
  return { version: 1, records, omitted };
}

