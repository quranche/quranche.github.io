import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync('app.js', 'utf8');
const start = source.indexOf('const useNativeMushafTrack =');
const end = source.indexOf('elements.verses.addEventListener("touchstart"', start);
assert(start >= 0 && end > start);

function setup({safari = false} = {}) {
  let wheel, scroll, time = 0, modal = false, menu = false, reader = true;
  let timerId = 0;
  const timers = new Map(), turns = [], state = { pageTransitioning: false };
  const makeNode = () => ({
    className: '', children: [],
    append(node) { this.children.push(node); },
    replaceChildren(node) { this.children = [node]; },
    querySelector(selector) {
      for (const child of this.children) {
        if ('.' + child.className === selector) return child;
        const found = child.querySelector?.(selector);
        if (found) return found;
      }
      return null;
    }
  });
  const classes = new Set(), body = {classList: {contains: () => menu}};
  const document = { body, activeElement: body, querySelector: () => modal, createElement: makeNode };
  const verses = Object.assign(makeNode(),{
    clientWidth: 700, scrollWidth: 940, scrollLeft: 0,
    classList: {add: n => classes.add(n), contains: n => classes.has(n)},
    focus: () => { document.activeElement = verses; },
    contains: target => target === verses || !!target?.inside,
    addEventListener(type, fn, options) {
      assert.equal(type, 'scroll'); assert.equal(options.passive, true); scroll = fn;
    }
  });
  const context = vm.createContext({
    state, performance: { now: () => time },
    navigator: {userAgent: safari ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/605.1.15 Version/26.2 Safari/605.1.15' : 'Chrome AppleWebKit Safari Macintosh', maxTouchPoints: 0},
    isMushafReader: () => reader, document, elements: {verses},
    window: { addEventListener(type, fn, options) {
      if (type !== 'wheel') return;
      assert.equal(options.passive, false); assert.equal(options.capture, true); wheel = fn;
    } },
    setTimeout: fn => {timers.set(++timerId, fn); return timerId;},
    clearTimeout: id => timers.delete(id),
    turnPage: n => turns.push(n)
  });
  vm.runInContext(source.slice(start, end), context);
  return { turns, state, verses, document, idle: () => {
    time += 300;
    for (const [id, fn] of [...timers]) {timers.delete(id); fn();}
  },
    mount: () => {const page = makeNode();context.mountMushafPage(page);return page;},
    nativeScroll: x => {verses.scrollLeft=x;scroll();},
    setModal: n => { modal = n; }, setReader: n => { reader = n; }, setMenu: n => { menu = n; },
    send(dx, dy = 0, extra = {}) {
      let prevented = false; time += 16;
      wheel({ deltaX: dx, deltaY: dy, deltaMode: 0, cancelable: true, target: verses,
        preventDefault: () => { prevented = true; }, ...extra });
      return prevented;
    }
  };
}
test('natural scrolling follows the RTL touch direction, with one turn per momentum stream', () => {
  const g = setup();
  assert(g.send(-8)); g.send(-22); assert.deepEqual(g.turns, []);
  g.send(-24); for (let i=0; i<30; i++) g.send(-5);
  assert.deepEqual(g.turns, [1]);
  g.idle(); g.send(60); g.send(20); assert.deepEqual(g.turns, [1,-1]);
});
test('vertical and diagonal scroll retain normal scrolling', () => {
  const g = setup();
  assert.equal(g.send(2, 30), false);
  assert.equal(g.send(100, 4), false);
  assert.deepEqual(g.turns, []);
  g.idle(); assert.equal(g.send(45, 50), false); assert.deepEqual(g.turns, []);
});
test('pinch, menus, modal dialogs, translation view and transitions cannot turn a page', () => {
  const g = setup();
  g.send(100, 0, {ctrlKey: true}); g.send(100,0,{metaKey:true});
  g.setModal(true); g.send(100); g.setModal(false);
  g.setMenu(true); g.send(100); g.setMenu(false);
  g.setReader(false); g.send(100); g.setReader(true);
  g.state.pageTransitioning = true; g.send(100);
  g.state.pageTransitioning = false; g.send(100);
  assert.deepEqual(g.turns, []);
  g.idle(); g.send(-4, 0, {deltaMode: 1}); assert.deepEqual(g.turns, [1]);
});
test('direct swipes over body, page margins and hidden controls require no click or menu', () => {
  const g = setup();
  assert(g.send(-40, 0, {target: {id: 'body'}}));
  assert.deepEqual(g.turns, [1]);
  g.idle(); assert(g.send(40, 0, {target: {id: 'page-margin'}}));
  assert.deepEqual(g.turns, [1,-1]);
});
test('Safari native scroller mounts in the middle before any click and turns using scroll events alone', () => {
  const g = setup({safari:true});
  const page = g.mount();
  assert.equal(page.dir,'rtl');
  assert.equal(g.verses.scrollLeft, 120);
  assert.equal(g.document.activeElement, g.verses);
  const surface = g.verses.children[0];
  g.nativeScroll(110); assert.deepEqual(g.turns,[]);
  g.nativeScroll(80); assert.deepEqual(g.turns,[1]);
  g.mount(); assert.equal(g.verses.children[0], surface);
  g.nativeScroll(0); assert.deepEqual(g.turns,[1]);
  g.idle(); assert.equal(g.verses.scrollLeft,120);
  g.nativeScroll(120); assert.deepEqual(g.turns,[1]);
  g.nativeScroll(160); assert.deepEqual(g.turns,[1,-1]);
});
test('Safari wheel and native scroll events share the same one-turn lock', () => {
  const g = setup({safari:true});
  g.mount();
  assert.equal(g.send(-12),false);
  g.nativeScroll(105);
  assert.equal(g.send(-30),true);
  assert.deepEqual(g.turns,[1]);
  g.nativeScroll(30); g.send(-40); assert.deepEqual(g.turns,[1]);
  g.idle(); g.nativeScroll(160); g.send(80); assert.deepEqual(g.turns,[1,-1]);
  g.idle(); g.setModal(true); g.nativeScroll(60); assert.deepEqual(g.turns,[1,-1]);
});
test('other browsers keep the original page layout', () => {
  const g = setup();
  const page = g.mount();
  assert.equal(g.verses.children[0],page);
  assert(!g.verses.classList.contains('native-mushaf-trackpad'));
});
test('Safari keeps a real overflow range and sticky, centered page content', () => {
  const css = readFileSync('styles.css','utf8');
  assert.match(css,/\.verses\.native-mushaf-trackpad\s*\{[^}]*overflow-x:\s*scroll;/);
  assert.match(css,/\.mushaf-gesture-track\s*\{[^}]*width:\s*calc\(100% \+ 240px\)/);
  assert.match(css,/\.mushaf-gesture-content\s*\{[^}]*position:\s*sticky;[^}]*width:\s*calc\(100% - 240px\)/);
  assert.match(source,/clearMushafSelection\(\);\s*mountMushafPage\(page\);/);
});
