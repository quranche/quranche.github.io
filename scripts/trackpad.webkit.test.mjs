import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { webkit } from 'playwright';

const root = resolve('.');
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.woff2':'font/woff2', '.ttf':'font/ttf', '.png':'image/png', '.webmanifest':'application/manifest+json' };
const server = createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://localhost');
    const file = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(root + sep)) {res.writeHead(403).end();return;}
    const bytes = await readFile(file);
    res.writeHead(200,{'Content-Type':mime[extname(file)] || 'application/octet-stream'}).end(bytes);
  } catch {res.writeHead(404).end();}
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
let browser;
try {
  browser = await webkit.launch();
  const page = await browser.newPage({
    viewport:{width:1280,height:800},
    userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15',
    serviceWorkers:'block'
  });
  await page.addInitScript(() => {
    localStorage.setItem('quran-chechen-reading-mode-v1','arabic');
    localStorage.setItem('quran-chechen-last-page-v1','20');
  });
  await page.goto('http://127.0.0.1:' + server.address().port);
  const waitPage = n => page.locator('.mushaf-page[data-page-number="'+n+'"]').waitFor({state:'visible', timeout:30000});
  const waitCentered = () => page.waitForFunction(() => {
    const v=document.querySelector('#verses');
    return v.scrollWidth - v.clientWidth >= 239 && Math.abs(v.scrollLeft - (v.scrollWidth-v.clientWidth)/2)<1;
  });
  const snapshot = () => page.evaluate(() => {
    const v=document.querySelector('#verses'), p=v.querySelector('.mushaf-page');
    return {visible:document.body.classList.contains('mushaf-chrome-visible'), width:v.clientWidth, pageWidth:p.getBoundingClientRect().width, left:p.getBoundingClientRect().left, viewportLeft:v.getBoundingClientRect().left};
  });
  await waitPage(20);await waitCentered();
  const initial=await snapshot();
  assert.equal(initial.visible,false);
  assert(Math.abs(initial.width-initial.pageWidth)<2);
  assert(Math.abs(initial.left-initial.viewportLeft)<2);

  // Arrow keys work immediately in the loaded full-page reader with no click.
  await page.keyboard.press('ArrowRight');
  await waitPage(21); await waitCentered();
  await page.waitForTimeout(350);
  await waitPage(21);
  assert.equal((await snapshot()).visible,false);
  await page.keyboard.press('ArrowLeft');
  await waitPage(20); await waitCentered();
  await page.waitForTimeout(350);
  await waitPage(20);
  assert.equal((await snapshot()).visible,false);
  console.log('WebKit: both arrow keys turn exactly one page with controls hidden.');

  // Drive native scroll offsets in a real WebKit layout, without a click or menu.
  await page.evaluate(() => {const v=document.querySelector('#verses');v.scrollLeft-=48;});
  await waitPage(21); await waitCentered();
  const after=await snapshot();
  assert.equal(after.visible,false);
  assert(Math.abs(after.left-after.viewportLeft)<2);
  await page.evaluate(() => {const v=document.querySelector('#verses');v.scrollLeft+=48;});
  await waitPage(20);await waitCentered();
  assert.equal((await snapshot()).visible,false);
  console.log('WebKit: native scroll in both directions turns real Quran pages without clicking, with stable layout and hidden chrome.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
