"""Extract numbered theme tables from the supplied 339-entry Word handbook."""
import json
from pathlib import Path
import re
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile

NS = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
SECTIONS = {
    '歇后语': 'xiehouyu', '成语': 'idiom', '俗语和惯用语': 'colloquial',
    '谚语': 'proverb', '名人名言与经典格言': 'maxim', '古诗文名句': 'quotation',
}
EXPECTED = {
    'xiehouyu': {'动物与生活场景': 16, '物件与场景': 16, '谐音与典故': 12},
    'idiom': {'四季与山水': 16, '外貌与神态': 12, '学习与做事': 23, '动作、场面与声音': 14,
              '寓言、历史与神话': 29, '品质、交往与思考': 19},
    'colloquial': {'日常口语': 16, '形象说法': 20, '整句俗话': 11},
    'proverb': {'学习与实践': 13, '交往、勤俭与生活': 17, '天气、节气与农事': 16},
    'maxim': {'学习、思考与实践': 17, '立志、修身与交往': 18, '文章与近现代作品': 9},
    'quotation': {'四时风物': 13, '山水与想象': 9, '亲情、友谊与家国': 11, '劳动、志气与哲理': 12},
}


def text(node):
    return ''.join(child.text or '' for child in node.iter(NS + 't')).strip()


def extract(source):
    with ZipFile(source) as archive:
        body = ET.fromstring(archive.read('word/document.xml')).find(NS + 'body')
    category = theme = None
    rows = []
    actual = {}
    for block in body:
        if block.tag == NS + 'p':
            heading = text(block)
            section = re.fullmatch(r'[一二三四五六]、(.+)（\d+ 条）', heading)
            if heading == '参考资料与使用说明':
                break
            if section:
                category = SECTIONS[section[1]]
                theme = None
            elif category and heading.split('（')[0] in EXPECTED[category]:
                theme = heading.split('（')[0]
        elif block.tag == NS + 'tbl':
            assert theme and category, 'Unclassified table'
            has_tone = category not in ('maxim', 'quotation')
            header, *entries = block.findall(NS + 'tr')
            assert [text(cell) for cell in header.findall(NS + 'tc')] == [
                '编号', '词句与拼音', '语气' if has_tone else '—', '释义与用法']
            themes = actual.setdefault(category, {})
            assert theme not in themes, (category, theme)
            themes[theme] = len(entries)
            for row in entries:
                number, phrase, tone, meaning = row.findall(NS + 'tc')
                phrase_parts = [text(p) for p in phrase.findall(NS + 'p')]
                assert phrase_parts[-1] == '读原文', phrase_parts
                title, pinyin, *sources = phrase_parts[:-1]
                tone = text(tone)
                meaning = '\n'.join(filter(None, map(text, meaning.findall(NS + 'p'))))
                assert title and re.search(r'[a-z]', pinyin) and meaning, phrase_parts
                entry = dict(number=int(text(number)), category=category, theme=theme,
                             text=title, pinyin=pinyin, meaning=meaning)
                if has_tone:
                    assert tone in ('褒义', '贬义', '中性') and not sources, entry
                    entry['tone'] = tone
                else:
                    assert not tone and len(sources) == 1 and sources[0], entry
                    entry['source'] = sources[0]
                rows.append(entry)
    assert sorted(x['number'] for x in rows) == list(range(1, 340))
    assert actual == EXPECTED, actual
    assert len({(x['category'], x['text']) for x in rows}) == 339
    return rows


def main(source):
    output = Path(__file__).resolve().parents[1] / 'assets' / 'extra-handbook.js'
    lines = [json.dumps(x, ensure_ascii=False, separators=(',', ': ')) for x in extract(source)]
    output.write_text('// 小学生语文积累手册（339条主题分类拼音版）：保留原编号和主题表顺序。\nexport const extraHandbook = [\n  ' + ',\n  '.join(lines) + ',\n];\n', encoding='utf-8')


if __name__ == '__main__':
    main(sys.argv[1])
