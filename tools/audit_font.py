import json, pathlib, collections, unicodedata as u
from fontTools.ttLib import TTFont
import uharfbuzz as hb
from io import BytesIO
f=TTFont('fonts/UthmanicHafs1Ver18.woff2')
cmap=f.getBestCmap()
verses=[v for p in pathlib.Path('data/chapters').glob('*.json') for v in json.loads(p.read_text())]
counts=collections.Counter(c for v in verses for c in v['text_uthmani'])
print('MISSING',[(hex(ord(c)),u.name(c,'?'),n) for c,n in counts.items() if ord(c) not in cmap])
print('MARKS',[(hex(ord(c)),u.name(c,'?'),n,cmap.get(ord(c))) for c,n in sorted(counts.items()) if u.category(c).startswith('M')])
print('DOTTED CIRCLE',cmap.get(0x25cc))
f.flavor=None
b=BytesIO();f.save(b)
font=hb.Font(hb.Face(b.getvalue()));hb.ot_font_set_funcs(font)
def shape(s):
    buf=hb.Buffer();buf.add_str(s);buf.guess_segment_properties();buf.language='ar';hb.shape(font,buf)
    return [(f.getGlyphName(x.codepoint),x.cluster) for x in buf.glyph_infos]
for v in [v for v in verses if v['verse_key'] in ['2:2','2:109','2:154','1:1']]:
    print('SHAPE',v['verse_key'],json.dumps(shape(v['text_uthmani'])))
    print('ISOLATED MARKS',[(w,shape(w)) for w in v['text_uthmani'].split() if all(u.category(c).startswith('M') for c in w)])
print('SOURCE_DOTTED_CIRCLES',counts.get('\u25cc',0))
