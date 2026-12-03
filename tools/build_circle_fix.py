from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
import io, uharfbuzz as hb, json, pathlib, hashlib
root=pathlib.Path('.')
src=root/'fonts/UthmanicHafs1Ver18.woff2'
dst=root/'fonts/UthmanicHafs1Ver18-display.woff2'
original=TTFont(src)
patched=TTFont(src)
original_map=original.getBestCmap().copy()
assert 0x25cc not in original_map
name='displayDottedCircleBlank'
order=patched.getGlyphOrder()
assert name not in order
patched.setGlyphOrder(order+[name])
patched['glyf'][name]=TTGlyphPen(None).glyph()
patched['hmtx'].metrics[name]=(0,0)
patched['maxp'].numGlyphs=len(order)+1
for table in patched['cmap'].tables:
    if table.isUnicode() and hasattr(table,'cmap'):
        table.cmap[0x25cc]=name
patched.save(dst)
result=TTFont(dst)
assert result.getBestCmap()=={**original_map,0x25cc:name}
assert result['glyf'][name].numberOfContours==0
assert result['hmtx'].metrics[name]==(0,0)
assert result.getGlyphOrder()[:-1]==order
for glyph in order:
    assert original['hmtx'].metrics[glyph]==result['hmtx'].metrics[glyph], glyph
    assert original['glyf'][glyph].compile(original['glyf'])==result['glyf'][glyph].compile(result['glyf']),glyph
def hbfont(path):
    f=TTFont(path);f.flavor=None;b=io.BytesIO();f.save(b)
    font=hb.Font(hb.Face(b.getvalue()));hb.ot_font_set_funcs(font);return font
def shape(font,text):
    b=hb.Buffer();b.add_str(text);b.direction='rtl';b.script='arab';b.language='ar';hb.shape(font,b)
    return [(g.codepoint,g.cluster,p.x_advance,p.y_advance,p.x_offset,p.y_offset) for g,p in zip(b.glyph_infos,b.glyph_positions)]
a,b=hbfont(src),hbfont(dst)
n=0
for p in (root/'data/chapters').glob('*.json'):
    for v in json.loads(p.read_text(encoding='utf-8')):
        t=v['text_uthmani']
        assert '\u25cc' not in t, v['verse_key']
        assert shape(a,t)==shape(b,t),v['verse_key']
        n+=1
assert n==6236
print('VERIFIED',n,'verses; all original glyph outlines, metrics, and shaping identical; only new empty U+25CC')
print('SHA256',hashlib.sha256(dst.read_bytes()).hexdigest())
