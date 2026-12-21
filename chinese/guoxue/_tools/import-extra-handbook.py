"""Extract the numbered tables from the supplied 305-entry Word handbook."""
import json
from pathlib import Path
import re
import sys
from xml.etree import ElementTree as ElementTree
from zipfile import ZipFile

NS = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
SECTIONS = {
    '歇后语': 'xiehouyu', '成语': 'idiom', '俗语和惯用语': 'colloquial',
    '谚语': 'proverb', '名人名言与经典格言': 'maxim', '古诗文名句': 'quotation',
}
EXPECTED = {
    'xiehouyu': {'褒义': 1, '贬义': 17, '中性': 20},
    'idiom': {'褒义': 46, '贬义': 13, '中性': 37},
    'colloquial': {'褒义': 7, '贬义': 14, '中性': 19},
    'proverb': {'褒义': 19, '贬义': 2, '中性': 21},
    'maxim': {'学习、思考与实践': 17, '立志、修身与交往': 18, '文章与近现代作品': 9},
    'quotation': {'四时风物': 13, '山水与想象': 9, '亲情、友谊与家国': 11, '劳动、志气与哲理': 12},
}


def text(node):
    return ''.join(child.text or '' for child in node.iter(NS + 't')).strip()


def main(source):
    with ZipFile(source) as archive:
        body = ElementTree.fromstring(archive.read('word/document.xml')).find(NS + 'body')
    category = group = None
    rows = []
    for block in body:
        if block.tag == NS + 'p':
            heading = text(block)
            section = re.fullmatch(r'[一二三四五六]、(.+)（\d+ 条）', heading)
            if heading == '参考资料与使用说明':
                break
            if section:
                category = SECTIONS[section[1]]
                group = None
            elif category and heading.split('（')[0] in EXPECTED[category]:
                group = heading.split('（')[0]
        elif block.tag == NS + 'tbl':
            assert group and category, 'Unclassified table'
            for row in block.findall(NS + 'tr')[1:]:
                number, phrase, meaning = map(text, row.findall(NS + 'tc'))
                entry = dict(number=int(number), category=category, group=group)
                if category in ('maxim', 'quotation'):
                    match = re.fullmatch(r'(.*[。？！])([^。？！]+)', phrase)
                    assert match, phrase
                    phrase, entry['source'] = match.groups()
                assert phrase and meaning, entry
                entry.update(text=phrase, meaning=meaning)
                rows.append(entry)
    assert len(rows) == 305 and sorted(x['number'] for x in rows) == list(range(1, 306))
    for category, groups in EXPECTED.items():
        for group, count in groups.items():
            assert sum(x['category'] == category and x['group'] == group for x in rows) == count, (category, group)
    output = Path(__file__).resolve().parents[1] / 'assets' / 'extra-handbook.js'
    lines = [json.dumps(x, ensure_ascii=False, separators=(',', ': ')) for x in rows]
    output.write_text('// 小学生语文积累手册：按文档原表顺序导入，编号为手册原编号。\nexport const extraHandbook = [\n  ' + ',\n  '.join(lines) + ',\n];\n', encoding='utf-8')


if __name__ == '__main__':
    main(sys.argv[1])
