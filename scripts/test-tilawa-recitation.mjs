import {chromium} from 'playwright';
import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=process.cwd();
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
  const bytes=await fs.readFile(path);res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream'});res.end(bytes);
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const fixture=resolve(process.argv[2]||'');
assert(process.argv[2],'Pass the verified recitation WAV');
const browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+fixture+'%noloop']});
try{
 const ctx=await browser.newContext({permissions:['microphone'],viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 const page=await ctx.newPage();const errors=[];const outside=[];
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message);});
 page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text());});
 page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(origin+'/'))outside.push(r.url());});
 await page.goto(origin+'/');
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await page.waitForFunction(()=>document.querySelectorAll('#surahList .surah-link').length===114);
 await page.locator('[data-view-target="learning"]').click();
 await page.locator('#tilawaInstall').waitFor({state:'visible'});
 await page.locator('#tilawaDownload').click();
 await page.waitForFunction(()=>document.getElementById('tilawaMic').disabled===false,null,{timeout:180000});
 console.log('Installed, model warmed up, microphone ready');
 assert.equal(await page.locator('#tilawaInstall').isVisible(),false);
 await ctx.setOffline(true);
 await page.reload();
 await page.waitForFunction(()=>document.querySelectorAll('#surahList .surah-link').length===114);
 await page.locator('[data-view-target="learning"]').click();
 await page.waitForFunction(()=>document.getElementById('tilawaMic').disabled===false,null,{timeout:180000});
 await page.locator('#learningMenu').click();
 await page.locator('#learningSurahList [data-chapter="36"]').click();
 await page.waitForFunction(()=>document.querySelector('#learningPage .mushaf-page')?.dataset.pageNumber==='440');
 // Verify exact source strings remain unchanged after adding learning word spans.
 const source=JSON.parse(await fs.readFile('data/pages/440.json','utf8'));
 const actual=await page.locator('#learningPage .mushaf-ayah-text').allTextContents();
 assert.deepEqual(actual,source.map(v=>v.text_uthmani));
 // Exercise history persistence using the actual manual self-check controls, not synthetic AI events.
 await page.locator('#learningMark').click();
 assert.equal(await page.locator('#learningErrors').textContent(),'Ошибки: 1');
 await page.locator('#learningReset').click();
 assert.equal(await page.locator('#learningPage .learning-prior-error').count(),1);
 await page.locator('#learningCorrect').click();
 await page.locator('#learningReset').click();
 assert.equal(await page.locator('#learningPage .learning-prior-error').count(),0);
 console.log('Manual error count, prior mark, clearing on correct reading, exact page source strings: OK');
 // Real Quran recording fed through Chromium's microphone capture API. No model output is mocked.
 await page.locator('#tilawaMic').click();
 await page.waitForFunction(()=>document.getElementById('learningStatus').textContent.includes('Слушаю'),null,{timeout:30000});
 await page.waitForFunction(()=>Number(document.getElementById('learningProgress').textContent.match(/\d+/)?.[0])>=12,null,{timeout:90000});
 const progress=await page.locator('#learningProgress').textContent();
 const errorCount=await page.locator('#learningErrors').textContent();
 await page.locator('#tilawaMic').click();
 await page.waitForFunction(()=>document.getElementById('tilawaMic').getAttribute('aria-pressed')==='false');
 console.log('Real recording 36:1–5 advanced through at least 12 words offline:',progress,'warnings before stop:',errorCount,'after stop:',await page.locator('#learningErrors').textContent());
 assert.deepEqual(outside,[],'Unexpected external requests');
 assert.deepEqual(errors,[],'Uncaught browser errors');
 console.log('Offline restart and model warmup OK, no external HTTP requests');
}finally{await browser.close();server.close();}
