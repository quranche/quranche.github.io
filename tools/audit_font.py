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

from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.boundsPen import BoundsPen
gs=f.getGlyphSet()
for cp in [0x6d6,0x6d7,0x6d8,0x6d9,0x6da,0x6db,0x6df,0x6e0,0x6e2,0x6ec,0x25cc]:
    name=cmap.get(cp)
    if not name: continue
    rec=RecordingPen();gs[name].draw(rec)
    bounds=BoundsPen(gs);gs[name].draw(bounds)
    print('GLYPH',hex(cp),name,'width',gs[name].width,'bounds',bounds.bounds,'contours',sum(op=='closePath' for op,args in rec.value),'components',[(op,args[0]) for op,args in rec.value if op=='addComponent'])

import urllib.request
for c,n in sorted(counts.items()):
    name=cmap.get(ord(c))
    if not name:continue
    rec=RecordingPen();gs[name].draw(rec)
    if name=='uni0600' or any(op=='addComponent' and args[0]=='uni0600' for op,args in rec.value):
        print('PLACEHOLDER',hex(ord(c)),u.name(c,'?'),n,name)
try:
    url='https://api.quran.com/api/v4/verses/by_key/2:109?fields=text_uthmani,text_qpc_hafs&words=true&word_fields=text_uthmani,text_qpc_hafs'
    obj=json.load(urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Quranche-read-only-audit'}),timeout=30))['verse']
    print('QPC_FIELDS',json.dumps({k:v for k,v in obj.items() if k.startswith('text_')},ensure_ascii=False))
    for w in obj.get('words',[]):
        if '\u06df' in w.get('text_uthmani',''):
            print('QPC_WORD',json.dumps({k:v for k,v in w.items() if k.startswith('text_')},ensure_ascii=False))
except Exception as e:print('QPC_ERROR',str(e))
for name in f.getGlyphOrder():
    if name in ['uni0600','uni06DF'] or 'zero' in name.lower():print('GLYPH_NAME',name)

alt=TTFont('fonts/AmiriQuran-Regular.ttf')
altmap=alt.getBestCmap(); altgs=alt.getGlyphSet()
bad={chr(0x6df),chr(0x6e3),chr(0x6eb)}
affected=[w for v in verses for w in v['text_uthmani'].split() if any(c in bad for c in w)]
missing={hex(ord(c)) for w in affected for c in w if ord(c) not in altmap}
print('ALT_AFFECTED_WORDS',len(affected),'MISSING',missing)
af=hb.Font(hb.Face(pathlib.Path('fonts/AmiriQuran-Regular.ttf').read_bytes()));hb.ot_font_set_funcs(af)
def altshape(w):
    buf=hb.Buffer();buf.add_str(w);buf.guess_segment_properties();buf.language='ar';hb.shape(af,buf)
    return [(alt.getGlyphName(x.codepoint),x.cluster) for x in buf.glyph_infos],buf
for c in sorted(bad):
    name=altmap.get(ord(c));rec=RecordingPen();altgs[name].draw(rec);bounds=BoundsPen(altgs);altgs[name].draw(bounds)
    print('ALT_GLYPH',hex(ord(c)),name,'width',altgs[name].width,'bounds',bounds.bounds,'contours',sum(op=='closePath' for op,args in rec.value))
    w=next(w for w in affected if c in w); print('ALT_EXAMPLE',w,altshape(w)[0])
invalid=[w for w in set(affected) if any(g in ('.notdef','uni25CC','dottedCircle') for g,i in altshape(w)[0])]
print('ALT_INVALID',len(invalid),invalid[:10])
assert not missing and not invalid
