import json, pathlib, urllib.request, unicodedata as ud, difflib, collections, sys, os, time
ROOT=pathlib.Path('.')
def load(p): return json.loads(p.read_text(encoding='utf-8'))
def fetch(url, headers={}):
    req=urllib.request.Request(url,headers={'Accept':'application/json','User-Agent':'Quranche-read-only-audit/1.0',**headers})
    with urllib.request.urlopen(req,timeout=40) as res: return json.load(res)
def index(files):
    out={}; duplicates=[]; invalid=[]; count=0
    for p in files:
        for v in load(p):
            k=v['verse_key']; t=v['text_uthmani']; count+=1
            if k in out: duplicates.append(k)
            out[k]=t
            if p.parent.name=='pages' and v.get('page_number')!=int(p.stem): invalid.append(k)
            if p.parent.name=='chapters' and int(k.split(':')[0])!=int(p.stem): invalid.append(k)
    return out,duplicates,invalid,count
chapter_files=sorted((ROOT/'data/chapters').glob('*.json'),key=lambda p:int(p.stem))
page_files=sorted((ROOT/'data/pages').glob('*.json'),key=lambda p:int(p.stem))
chap,cd,ci,cn=index(chapter_files); pages,pd,pi,pn=index(page_files)
expected={f"{c['id']}:{n}" for c in load(ROOT/'data/chapters.json') for n in range(1,c['verses_count']+1)}
def mark(c): return ud.category(c).startswith('M')
def compare(local, ref):
    rows=[]; summary=collections.Counter(); by_chapter=collections.defaultdict(collections.Counter)
    for k in sorted(local.keys()|ref.keys(),key=lambda k:tuple(map(int,k.split(':')))):
        a,b=local.get(k),ref.get(k)
        ch=by_chapter[k.split(':')[0]]; ch['checked']+=1
        if a==b: continue
        summary['different_verses']+=1; ch['different_verses']+=1
        if a is None or b is None:
            summary['missing_or_extra_verses']+=1;ch['missing_or_extra_verses']+=1
            rows.append({'key':k,'missing':a is None,'extra':b is None});continue
        if ud.normalize('NFD',a)==ud.normalize('NFD',b):
            summary['canonical_order_only']+=1; ch['canonical_order_only']+=1
        aa,bb=ud.normalize('NFD',a),ud.normalize('NFD',b)
        changes=[]
        for op,i,j,x,y in difflib.SequenceMatcher(None,aa,bb,autojunk=False).get_opcodes():
            if op=='equal':continue
            extra=sum(map(mark,aa[i:j])); missing=sum(map(mark,bb[x:y]))
            other_extra=len(aa[i:j])-extra;other_missing=len(bb[x:y])-missing
            for key,n in [('extra_marks',extra),('missing_marks',missing),('extra_other_codepoints',other_extra),('missing_other_codepoints',other_missing)]:
                summary[key]+=n;ch[key]+=n
            changes.append({'op':op,'local_offset_nfd':i,'reference_offset_nfd':x,'local_codepoints':[f'U+{ord(c):04X}' for c in aa[i:j]],'reference_codepoints':[f'U+{ord(c):04X}' for c in bb[x:y]]})
        rows.append({'key':k,'local':a,'reference':b,'changes':changes})
    return {'summary':dict(summary),'by_chapter':{k:dict(v) for k,v in by_chapter.items()},'differences':rows}
report={'local_coverage':{'chapter_files':len(chapter_files),'page_files':len(page_files),'chapter_verses':cn,'page_verses':pn,'expected_verses':len(expected),'chapter_missing':sorted(expected-chap.keys()),'page_missing':sorted(expected-pages.keys()),'chapter_extra':sorted(chap.keys()-expected),'page_extra':sorted(pages.keys()-expected),'chapter_duplicates':cd,'page_duplicates':pd,'invalid_membership':ci+pi},'internal':compare(pages,chap)}
print('LOCAL COVERAGE',json.dumps(report['local_coverage'],ensure_ascii=False),flush=True)
print('INTERNAL COMPARISON',json.dumps(report['internal']['summary']),flush=True)
ref=None;source=None;errors=[]
# The same Uthmani text field used by the app. No third-party substitution.
for base in ('https://api.quran.com/api/v4','https://api.qurancdn.com/api/v4'):
    try:
        vs=fetch(base+'/quran/verses/uthmani')['verses']
        candidate={v['verse_key']:v['text_uthmani'] for v in vs}
        if len(vs)!=len(candidate) or set(candidate)!=expected: raise ValueError(f'Incomplete reference: {len(vs)} rows, {len(candidate)} keys')
        ref=candidate;source=base+'/quran/verses/uthmani';break
    except Exception as e: errors.append(f'{base}: {e}')
# Official authenticated content endpoint, if credentials were explicitly configured.
if ref is None and os.getenv('QURAN_ACCESS_TOKEN') and os.getenv('QURAN_CLIENT_ID'):
    base='https://apis.quran.foundation/content/api/v4/quran/verses/uthmani'
    try:
        vs=fetch(base,{'x-auth-token':os.environ['QURAN_ACCESS_TOKEN'],'x-client-id':os.environ['QURAN_CLIENT_ID']})['verses']
        candidate={v['verse_key']:v['text_uthmani'] for v in vs}
        if len(vs)!=len(candidate) or set(candidate)!=expected:raise ValueError('Incomplete official reference')
        ref=candidate;source=base
    except Exception as e: errors.append(f'Official API: {e}')
report['source']=source; report['reference_errors']=errors
if ref is not None:
    report['chapters_vs_quran_com']=compare(chap,ref)
    report['pages_vs_quran_com']=compare(pages,ref)
    print('REFERENCE',source,len(ref),flush=True)
    for name in ('chapters_vs_quran_com','pages_vs_quran_com'):
        print(name,json.dumps(report[name]['summary']),flush=True)
        for k,v in report[name]['by_chapter'].items():
            print(name,'SURAH',k,json.dumps(v),flush=True)
    keys={r['key'] for name in ('chapters_vs_quran_com','pages_vs_quran_com') for r in report[name]['differences']}
    print('UNIQUE DIFFERING VERSE KEYS',len(keys),flush=True)
else: print('REFERENCE UNAVAILABLE',json.dumps(errors),flush=True)
pathlib.Path('quran-audit-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
if ref is None: sys.exit(2)
