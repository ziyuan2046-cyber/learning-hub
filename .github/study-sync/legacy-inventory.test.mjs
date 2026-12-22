import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectLocalStudyData } from './legacy-inventory.mjs';

function fakeStorage(entries) {
  const store = new Map(Object.entries(entries));
  return { length: store.size, key: i => [...store.keys()][i] ?? null, getItem: k => store.get(k) ?? null };
}

test('selects only existing allowlisted records in all five apps; preserves original strings', () => {
  const input = {
    'hanzi-error-book-v1': '[{"char":"学"}]', 'hanzi-recognition-v1': '[]',
    'guoxue-favorites-v5': '["poem-1"]', 'guoxue-memorized-v1': '[]',
    'guoxue-read-v5': '[]', 'guoxue-completed-days-v1': '{}',
    'guoxue-history-v1': '[]', 'guoxue-prefs-v5': '{}',
    'waiyan-review-v1': '{}', 'waiyan-book': 'g1-up',
    'xiaoyuan:progress:lesson-1': '[1,2]', 'xiaoyuan:video-position:lesson-2': '31.5',
    'xiaoyuan:media-show-chinese': 'false', 'xiaoyuan:show-chinese': 'true', 'math-book': 'g4-down',
  };
  const storage = fakeStorage({ ...input, 'auth-token': 'private', 'other-app:progress': '{}', 'xiaoyuan:progress:': 'bad' });
  const result = inspectLocalStudyData(storage);
  assert.deepEqual(Object.fromEntries(result.records.map(({key, value}) => [key, value])), input);
  assert.equal(new Set(result.records.map(x => x.course)).size, 5);
  assert.deepEqual(result.omitted, []);
});

test('personal text requires a separate opt-in', () => {
  const storage = fakeStorage({ 'guoxue-personal-text-v1:poem-5': '"自定义内容"' });
  assert.deepEqual(inspectLocalStudyData(storage).records, []);
  assert.deepEqual(inspectLocalStudyData(storage).omitted, [{ course: 'guoxue', kind: 'personal-text' }]);
  assert.deepEqual(inspectLocalStudyData(storage, {includePersonalText: true}).records[0], {
    course: 'guoxue',kind: 'personal-text',key: 'guoxue-personal-text-v1:poem-5',value: '"自定义内容"',
  });
});

test('empty and inaccessible storage are not confused', () => {
  assert.deepEqual(inspectLocalStudyData(fakeStorage({})), { version: 1, records: [], omitted: [] });
  assert.throws(() => inspectLocalStudyData({get length() { throw new Error('storage unavailable'); }}), /unavailable/);
});
