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
const browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{
 const ctx=await browser.newContext({permissions:['microphone'],viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 await ctx.addInitScript(()=>{
   const media=navigator.mediaDevices, get=media.getUserMedia.bind(media);
   window.__micStreams=[];window.__micRequests=0;
   media.getUserMedia=async(...args)=>{window.__micRequests++;const stream=await get(...args);window.__micStreams.push(stream);return stream;};
 });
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
 await page.locator('#learningMenu').click();
 await page.waitForFunction(()=>getComputedStyle(document.getElementById('sidebar')).visibility==='visible' && document.body.classList.contains('menu-open'));
 assert.equal(await page.locator('#surahList .surah-link').count(),114);
 await page.locator('#surahList [data-chapter="114"]').scrollIntoViewIfNeeded();
 await page.locator('#surahList [data-chapter="114"]').click();
 await page.waitForFunction(()=>document.querySelector('#learningPage .mushaf-page')?.dataset.pageNumber==='604');
 await page.waitForFunction(()=>!document.body.classList.contains('menu-open'));
 const rect=await page.locator('#learningPage .mushaf-page').boundingBox();
 assert(rect && Math.abs(rect.height-844)<3,'Page must fill viewport: '+JSON.stringify(rect));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1),true,'No document scrolling');
 const source=JSON.parse(await fs.readFile('data/pages/604.json','utf8'));
 assert.deepEqual(await page.locator('#learningPage .mushaf-ayah-text').allTextContents(),source.map(v=>v.text_uthmani));
 await page.locator('#learningPage').click({position:{x:195,y:350}});
 await page.waitForFunction(()=>!document.body.classList.contains('learning-chrome-hidden'));
 const panel=await page.locator('.learning-panel').boundingBox(), nav=await page.locator('.bottom-nav').boundingBox();
 assert(panel && nav && panel.y+panel.height<=nav.y+1,'Panel overlaps nav: '+JSON.stringify({panel,nav}));
 assert.equal(await page.locator('.learning-buttons button').count(),3);
 assert.equal(await page.locator('#learningPrevious,#learningNext').count(),0);
 assert(panel.width<=300 && panel.height<=125,'Panel is not compact: '+JSON.stringify(panel));
 assert.equal(await page.locator('#tilawaPronunciation').count(),0);
 assert.deepEqual(await page.locator('#learningPage .mushaf-page').boundingBox(),rect,'Chrome must not reflow the page');
 await page.locator('#learningPage').click({position:{x:195,y:350}});
 await page.waitForFunction(()=>document.body.classList.contains('learning-chrome-hidden'));
 assert.deepEqual(await page.locator('#learningPage .mushaf-page').boundingBox(),rect);
 await page.locator('#learningPage').click({position:{x:195,y:350}});
 await page.locator('#learningMenu').click();
 await page.locator('#surahList [data-chapter="2"]').scrollIntoViewIfNeeded();
 await page.locator('#surahList [data-chapter="2"]').click();
 await page.waitForFunction(()=>document.querySelector('#learningPage .mushaf-page')?.dataset.pageNumber==='2');
 // Exercise an actual touch sequence on the same DOM event handlers used on iOS.
 await page.evaluate(()=>{
 const el=document.getElementById('learningPage');
 const touch=(x,y)=>new Touch({identifier:1,target:el,clientX:x,clientY:y});
 el.dispatchEvent(new TouchEvent('touchstart',{touches:[touch(100,300)],bubbles:true}));
 el.dispatchEvent(new TouchEvent('touchend',{changedTouches:[touch(240,302)],bubbles:true}));
 });
 await page.waitForFunction(()=>document.querySelector('#learningPage .mushaf-page')?.dataset.pageNumber==='3');
 assert.equal(await page.evaluate(()=>document.body.classList.contains('learning-chrome-hidden')),true);
 console.log('PASS: shared drawer 114 surahs, last surah selection, fixed page, exact source strings, no control overlap, tap and swipe');
 await page.evaluate(()=>document.fonts.ready);
 const layout=await page.locator('#learningPage .mushaf-page-text').evaluate(el=>{
  const r=document.createRange();r.selectNodeContents(el);return {font:parseFloat(getComputedStyle(el).fontSize),height:el.clientHeight,content:r.getBoundingClientRect().height};
 });
 assert(layout.font>=20,'Font too small on page 3: '+JSON.stringify(layout));
 assert(layout.content/layout.height>=0.68,'Text uses too little page height: '+JSON.stringify(layout));
 assert(layout.content<=layout.height+4,'Text overflows: '+JSON.stringify(layout));
 console.log('Page 3 font and content height:',layout);
 await page.waitForTimeout(450);
 await page.locator('#learningPage').click({position:{x:195,y:350}});
 await page.locator('#tilawaMic').click();
 await page.waitForFunction(()=>document.getElementById('learningStatus').textContent.includes('Слушаю'),null,{timeout:30000});
 const before=await page.evaluate(()=>({requests:window.__micRequests,live:window.__micStreams[0]?.getAudioTracks()[0]?.readyState}));
 assert.deepEqual(before,{requests:1,live:'live'});
 await page.locator('#learningPage').click({position:{x:195,y:350}});
 await page.evaluate(()=>{
 const el=document.getElementById('learningPage');
 const touch=(x,y)=>new Touch({identifier:1,target:el,clientX:x,clientY:y});
 el.dispatchEvent(new TouchEvent('touchstart',{touches:[touch(100,300)],bubbles:true}));
 el.dispatchEvent(new TouchEvent('touchend',{changedTouches:[touch(240,302)],bubbles:true}));
 });
 await page.waitForTimeout(450);
 await page.waitForFunction(()=>document.querySelector('#learningPage .mushaf-page')?.dataset.pageNumber==='4');
 await page.waitForFunction(()=>document.getElementById('learningStatus').textContent.includes('Слушаю'));
 assert.deepEqual(await page.evaluate(()=>({requests:window.__micRequests,live:window.__micStreams[0]?.getAudioTracks()[0]?.readyState})),before,'Microphone must not reopen or stop on page turn');
 await page.locator('#learningPage').click({position:{x:195,y:350}});
 await page.locator('#tilawaMic').click();
 await page.waitForFunction(()=>window.__micStreams[0].getAudioTracks()[0].readyState==='ended');
 await page.waitForFunction(()=>document.getElementById('tilawaMic').getAttribute('aria-pressed')==='false');
 console.log('PASS: original microphone track remains live across page switch; explicit Stop releases it');
 assert.deepEqual(outside,[],'Unexpected external requests');
 assert.deepEqual(errors,[],'Uncaught browser errors');
 console.log('PASS: no external HTTP requests or uncaught browser errors');
}finally{await browser.close();server.close();}
