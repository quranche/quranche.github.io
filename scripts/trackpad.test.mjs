import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync('app.js', 'utf8');
const start = source.indexOf('let mushafWheelGesture = null;');
const end = source.indexOf('elements.verses.addEventListener("touchstart"', start);
assert(start >= 0 && end > start);

function setup() {
  let wheel, time = 0, modal = false, menu = false, reader = true;
  const turns = [], state = { pageTransitioning: false };
  vm.runInNewContext(source.slice(start, end), {
    state, performance: { now: () => time },
    isMushafReader: () => reader,
    document: { body: { classList: { contains: () => menu } }, querySelector: () => modal },
    elements: { verses: { clientWidth: 700 } },
    window: { addEventListener(type, fn, options) {
      assert.equal(type, 'wheel'); assert.equal(options.passive, false);
      assert.equal(options.capture, true); wheel = fn;
    } },
    turnPage: n => turns.push(n)
  });
  return { turns, state, idle: () => { time += 300; },
    setModal: n => { modal = n; }, setReader: n => { reader = n; }, setMenu: n => { menu = n; },
    send(dx, dy = 0, extra = {}) {
      let prevented = false; time += 16;
      wheel({ deltaX: dx, deltaY: dy, deltaMode: 0, cancelable: true,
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
