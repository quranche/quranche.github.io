from fontTools.ttLib import TTFont
import io, uharfbuzz as hb, json, pathlib, collections
p=pathlib.Path('fonts/UthmanicHafs1Ver18.woff2')
f=TTFont(p); print('FONT',f['name'].getDebugName(1), 'TABLES', list(f.keys()))
cm=f.getBestCmap(); print('CIRCLE',[(hex(c),cm.get(c)) for c in [0x25cc,0x06d6,0x06d7,0x06df,0x06e0]])
f.flavor=None; b=io.BytesIO(); f.save(b); face=hb.Face(b.getvalue()); font=hb.Font(face); hb.ot_font_set_funcs(font)
circle= f.getGlyphID(cm[0x25cc]) if 0x25cc in cm else None
def shape(t, flags=0):
    buf=hb.Buffer();buf.add_str(t);buf.direction='rtl';buf.script='arab';buf.language='ar';buf.flags=flags;hb.shape(font,buf)
    return [(g.codepoint,g.cluster, p.x_advance,p.x_offset,p.y_offset) for g,p in zip(buf.glyph_infos,buf.glyph_positions)]
count=collections.Counter(); examples=[]
for p in pathlib.Path('data/chapters').glob('*.json'):
    for v in json.loads(p.read_text()):
        t=v['text_uthmani']; a=shape(t); b=shape(t,hb.BufferFlags.DO_NOT_INSERT_DOTTED_CIRCLE)
        if a!=b:
            count['verses']+=1
            count['extra_glyphs']+=len(a)-len(b)
            if len(examples)<15 or v['verse_key']=='2:109':
                examples.append((v['verse_key'],[(i,hex(ord(c))) for i,c in enumerate(t) if 0x06d6<=ord(c)<=0x06ed], [x for x in a if x[0]==circle],len(a),len(b)))
        if circle is not None and any(x[0]==circle for x in a):count['circle_verses']+=1
        for c in t:
            if ord(c) not in cm: count['missing_'+hex(ord(c))]+=1
print('COUNTS',dict(count));print('EXAMPLES',examples)
t=next(v['text_uthmani'] for v in json.loads(pathlib.Path('data/chapters/2.json').read_text()) if v['verse_key']=='2:109')
for w in t.split():
    if any(0x06d6<=ord(c)<=0x06ed for c in w):print('WORD',repr(w),shape(w),shape(w,hb.BufferFlags.DO_NOT_INSERT_DOTTED_CIRCLE))
