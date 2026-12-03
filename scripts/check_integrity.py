#!/usr/bin/env python3
"""Read-only integrity check against pinned pre-hardening snapshot, NOT external certification."""
import subprocess, hashlib, json
from pathlib import Path
BASE = "b4a37f72d93f91e2dcfca61f66bfebd7c793fc98"
def git(*args):
    return subprocess.check_output(["git", *args])
paths = git("ls-tree","-r","--name-only",BASE,"--","data","fonts").decode().splitlines()
assert paths, "Missing baseline"
actual = git("ls-files","--","data","fonts").decode().splitlines()
assert set(paths)==set(actual), "Protected file list changed"
for p in paths:
    assert hashlib.sha256(Path(p).read_bytes()).digest()==hashlib.sha256(git("show",BASE+":"+p)).digest(), p
def read(p): return json.loads(Path(p).read_text())
chapters = {}
for n in range(1,115):
    for v in read(f"data/chapters/{n}.json"):
        k=v["verse_key"]; assert k not in chapters; chapters[k]=v
pages={}
for n in range(1,605):
    for v in read(f"data/pages/{n}.json"):
        k=v["verse_key"]; assert k not in pages; assert v["page_number"]==n
        pages[k]=v
assert len(chapters)==len(pages)==6236
assert chapters.keys()==pages.keys()
for k,v in chapters.items():
    assert v["text_uthmani"]==pages[k]["text_uthmani"], k
    assert v["page_number"]==pages[k]["page_number"], k
print(f"OK: {len(paths)} protected files, 6236 verses, 604 pages; baseline only")
