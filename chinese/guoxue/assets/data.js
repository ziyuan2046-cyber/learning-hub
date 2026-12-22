import { packData } from './pack-data.js';
import { classicData } from './classic-data.js';
import { textbookRecitations } from './textbook-recitation.js';
import { attachmentRecitations } from './attachment-recitation.js';
import { correctedTranslations } from './translation-fixes.js';
import { extraHandbook } from './extra-handbook.js';

export const categories = [
  { id: 'poetry', name: '古诗词', short: '诗', color: '#A94B3C', soft: '#F4E5E0', icon: 'poem', description: '诗、词、曲' },
  { id: 'idiom', name: '成语', short: '成', color: '#8A5B36', soft: '#F3E7D8', icon: 'fable', description: '释义与例句' },
  { id: 'xiehouyu', name: '歇后语', color: '#895043', soft: '#F4E4DD', icon: 'fable' },
  { id: 'colloquial', name: '俗语习语', color: '#376758', soft: '#DFEBE4', icon: 'rules' },
  { id: 'proverb', name: '谚语', color: '#775827', soft: '#F4EBD7', icon: 'book' },
  { id: 'maxim', name: '名言格言', color: '#5B5B82', soft: '#EBE8F4', icon: 'lunyu' },
  { id: 'quotation', name: '诗文名句', color: '#975443', soft: '#F4E6DC', icon: 'poem' },
  { id: 'classical', name: '文言文', short: '文', color: '#4A657D', soft: '#E2EAF0', icon: 'three', description: '古文名篇' },
  { id: 'fable', name: '寓言', short: '寓', color: '#9A6A2F', soft: '#F2E8D5', icon: 'fable', description: '寓言故事' },
  { id: 'myth', name: '神话传说', short: '神', color: '#6E6244', soft: '#EEE9DC', icon: 'rules', description: '传统故事' },
  { id: 'sanzi', name: '三字经', short: '三', color: '#8A5B36', soft: '#F3E7D8', icon: 'three', description: '蒙学经典' },
  { id: 'lunyu', name: '论语', short: '论', color: '#4A657D', soft: '#E2EAF0', icon: 'three', description: '孔子言行' },
  { id: 'dizigui', name: '弟子规', short: '规', color: '#3D6159', soft: '#E2EBE5', icon: 'rules', description: '行为规范' },
  { id: 'qianziwen', name: '千字文', short: '千', color: '#9A6A2F', soft: '#F2E8D5', icon: 'poem', description: '识字启蒙' },
  { id: 'daily', name: '日积月累', short: '积', color: '#8A5B36', soft: '#F6EADA', icon: 'book', description: '谚语、名言与文化常识' },
  { id: 'text-recitation', name: '课文背诵', short: '背', color: '#245544', soft: '#E4EEE7', icon: 'book', description: '课后要求背诵的课文' },
];

export const extraCategoryOrder = ['xiehouyu', 'idiom', 'colloquial', 'proverb', 'maxim', 'quotation'];
export const extraTones = ['褒义', '贬义', '中性'];
export const extraThemes = Object.fromEntries(extraCategoryOrder.map(category => [category,
  [...new Set(extraHandbook.filter(row => row.category === category).map(row => row.theme))],
]));

const shortThemeLabels = {
  '动物与生活场景': '动物生活', '物件与场景': '物件场景', '谐音与典故': '谐音典故',
  '四季与山水': '四季山水', '外貌与神态': '外貌神态', '学习与做事': '学习做事',
  '动作、场面与声音': '场景声响', '寓言、历史与神话': '典故传说', '品质、交往与思考': '品行思考',
  '学习与实践': '学习实践', '交往、勤俭与生活': '生活处世', '天气、节气与农事': '农时气象',
  '学习、思考与实践': '学思实践', '立志、修身与交往': '立志修身', '文章与近现代作品': '文章名句',
  '山水与想象': '山水想象', '亲情、友谊与家国': '亲友情怀', '劳动、志气与哲理': '劳志哲理',
};
export const extraThemeLabel = theme => shortThemeLabels[theme] || theme;

const categoryById = Object.fromEntries(categories.map(c => [c.id, c]));
const gradeLabels = ['一年级', '二年级', '三年级', '四年级', '五年级', '六年级'];
const titleFixes = {
  'extra-72-poem-72': { title: '行路难（其一）', author: '李白' },
  'extra-81-poem-81': { title: '行香子·树绕村庄', author: '秦观' },
  'extra-86-poem-86': { title: '渔家傲·秋思' },
  'extra-88-poem-88': { title: '破阵子·为陈同甫赋壮词以寄之' },
};
const pinyinFixes = {
  'pack-2-上-poem-18': pinyin => pinyin.replace('chì lēi chuān', 'chì lè chuān').replace('dī jiàn niú', 'dī xiàn niú'),
  'pack-5-上-poem-82': pinyin => pinyin.replace('mò ér shí zhī', 'mò ér zhì zhī').replace('shì zhī yě', 'shì zhì yě'),
  'pack-6-上-poem-100': pinyin => pinyin.replace('hū jiàn', 'hū xiàn'),
};

function normalize(item, index, extra = false) {
  const category = categoryById[item.category] || categories[0];
  return {
    order: index,
    ...item,
    ...titleFixes[item.id],
    meaning: correctedTranslations[item.id] ?? item.meaning,
    translationCorrected: Object.hasOwn(correctedTranslations, item.id),
    pinyin: pinyinFixes[item.id]?.(item.pinyin) ?? item.pinyin,
    category: category.id,
    categoryName: category.name,
    image: item.image || (category.id === 'classical' ? 'classic-books' : 'poetry-mountain-river'),
    gradeLabel: extra ? '课外拓展' : (item.sourceType === 'classics' ? gradeLabels[item.grade - 1] : (item.gradeLabel || (gradeLabels[item.grade - 1] + item.volume + '册'))),
    volumeLabel: extra ? '课外' : (item.volume + '册'),
    scopeType: extra ? 'extra' : 'textbook',
    scopeName: extra ? '课外拓展' : '教材内容',
    sourceLabel: extra ? (item.sourceLabel || '拓展诗词包') : (item.sourceLabel || (item.sourceType === 'classics' ? '国学经典' : (gradeLabels[item.grade - 1] + item.volume + '册 · 必背'))),
  };
}

const baseItems = [
  ...packData.lesson.map((item, index) => normalize(item, index, false)),
  ...packData.extra.map((item, index) => normalize(item, 1000 + index, true)),
  ...classicData.map((item, index) => normalize(item, 2000 + index, false)),
  ...textbookRecitations.map((item, index) => ({ ...normalize(item, 3000 + index), scopeType: 'recitation', scopeName: '课本必背' })),
];

const titleKey = title => title.replace(/[\p{P}\p{Z}\s]/gu, '');
const textKey = text => (text || '').replace(/[\p{P}\p{Z}\s]/gu, '');
const explicitMatches = {
  'guide-6b-07': 'pack-6-下-poem-112',
  'guide-6b-11-1': 'pack-6-下-poem-113',
};
const existingById = new Map(baseItems.map(item => [item.id, item]));
export const reciteAliases = {
  'recite-4b-stars': ['guide-4b-06', 'guide-4b-07', 'guide-4b-08'],
};
export const handoutItems = attachmentRecitations.map((row, index) => {
  const matched = existingById.get(explicitMatches[row.id]) || baseItems.find(item => item.grade === row.grade && item.volume === row.volume && item.scopeType !== 'extra' && titleKey(item.title) === titleKey(row.title));
  const name = gradeLabels[row.grade - 1] + row.volume + '册';
  const excerpt = row.text;
  const aligned = Boolean(matched?.pinyin && textKey(excerpt) === textKey(matched.excerpt));
  const item = normalize({ ...matched, ...row, id: matched?.id || row.id, gradeLabel: name,
    excerpt, sourceLabel: '随附复习资料', sourceType: 'handout-recitation',
    range: row.requirement, audioId: aligned ? matched.id : '', pinyin: aligned ? matched.pinyin : '',
    audioText: aligned ? matched.excerpt : '', author: row.author || matched?.author || '',
    dynasty: row.dynasty || matched?.dynasty || '', importKey: row.id,
  }, index);
  return { ...item, handout: true, scopeType: matched?.scopeType || 'recitation', scopeName: matched?.scopeName || '课本必背' };
});
const updates = new Map(handoutItems.map(item => [item.id, item]));
const catalog = [...baseItems.map(item => updates.get(item.id) || item), ...handoutItems.filter(item => !existingById.has(item.id))];
const extraKey = text => textKey(text.normalize('NFKC'));
const extraByTitle = new Map(catalog.filter(item => item.scopeType === 'extra').map(item => [`${item.category}:${extraKey(item.title)}`, item]));
const fullTexts = catalog.filter(item => ['classical', 'poetry'].includes(item.category))
  .map(item => [item, extraKey(item.excerpt)]);
const merged = new Map();
const additions = [];
for (const [index, row] of extraHandbook.entries()) {
  const existing = extraByTitle.get(`${row.category}:${extraKey(row.text)}`);
  const metadata = { extraTheme: row.theme, extraTone: row.tone || '', handbookNumber: row.number,
    handbookOrder: index, handbookPinyin: row.pinyin, handbookMeaning: row.meaning, handbookSource: row.source || '' };
  if (existing) {
    merged.set(existing.id, {...existing, ...metadata});
    continue;
  }
  const related = row.source && fullTexts.find(([, text]) => text.includes(extraKey(row.text)))?.[0];
  additions.push(normalize({id: `handbook-${row.number}`, title: row.text, category: row.category, excerpt: row.text,
    meaning: row.meaning, sourceType: 'extra-handbook', sourceLabel: '小学生语文积累手册', relatedId: related?.id,
    ...metadata}, 4000 + row.number, true));
}
// Older extracurricular idioms that are not in the handbook still use the same theme filters.
const legacyIdiomLabels = {
  '精益求精': ['学习与做事', '褒义'], '别出心裁': ['学习与做事', '褒义'], '水到渠成': ['学习与做事', '中性'],
  '温故知新': ['学习与做事', '褒义'], '锲而不舍': ['学习与做事', '褒义'], '手不释卷': ['学习与做事', '褒义'],
  '饮水思源': ['品质、交往与思考', '褒义'],
};
export const items = [...catalog.map(item => {
  if (merged.has(item.id)) return merged.get(item.id);
  const labels = item.scopeType === 'extra' && item.category === 'idiom' && legacyIdiomLabels[item.title];
  return labels ? {...item, extraTheme: labels[0], extraTone: labels[1]} : item;
}), ...additions];

export const lessonItems = items.filter(i => i.scopeType === 'textbook');
const extraOrder = (item) => {
  const position = extraCategoryOrder.indexOf(item.category);
  return (position < 0 ? extraCategoryOrder.length : position) * 10000 + (extraThemes[item.category]?.indexOf(item.extraTheme) ?? 0) * 1000;
};
export const extraItems = items.filter(i => i.scopeType === 'extra').sort((a, b) =>
  extraOrder(a) - extraOrder(b) || (a.handbookOrder ?? Infinity) - (b.handbookOrder ?? Infinity) || a.order - b.order);
export const classicItems = items.filter(i => i.sourceType === 'classics');
export const itemById = Object.fromEntries(items.map(i => [i.id, i]));

export const grades = Array.from({ length: 6 }, (_, i) => ({ grade: i + 1, label: gradeLabels[i] }));
export const volumeOptions = [{ id: 'all', label: '全册' }, { id: '上', label: '上册' }, { id: '下', label: '下册' }];
export const categoryMap = categoryById;

export function searchItems(list, options = {}) {
  const grade = options.grade || 'all';
  const category = options.category || 'all';
  const volume = options.volume || 'all';
  const scope = options.scope || 'all';
  const {extraTheme = 'all', extraTone = 'all'} = options;
  const query = String(options.keyword || '').trim().toLowerCase();
  const plainPinyin = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z]/g, '');
  const pinyinQuery = /^[\p{Script=Latin}\p{M}\s,.'’-]+$/u.test(query) ? plainPinyin(query) : '';
  const normalizedQuery = extraKey(query);
  return list.filter(item => {
    if (scope !== 'all' && item.scopeType !== scope) return false;
    if (grade !== 'all' && item.grade !== Number(grade)) return false;
    if (category !== 'all' && item.category !== category) return false;
    if (volume !== 'all' && item.volume !== volume) return false;
    if (extraTheme !== 'all' && item.extraTheme !== extraTheme) return false;
    if (extraTone !== 'all' && item.extraTone !== extraTone) return false;
    if (!query) return true;
    const haystack = [item.title, item.author, item.dynasty, item.excerpt, item.meaning, item.tags, item.sourceLabel, item.range, item.notes?.flat().join(' '),
      item.extraTheme, extraThemeLabel(item.extraTheme), item.extraTone, item.handbookSource, item.handbookMeaning].filter(Boolean).join(' ').toLowerCase();
    return haystack.includes(query) || Boolean(item.handbookNumber && normalizedQuery && extraKey(haystack).includes(normalizedQuery)) ||
      Boolean(pinyinQuery && (item.handbookPinyin || item.extraTheme && item.pinyin) && plainPinyin(item.handbookPinyin || item.pinyin).includes(pinyinQuery));
  });
}
