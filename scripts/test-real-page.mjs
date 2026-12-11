import {chromium} from 'playwright';
import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=process.cwd();
const wav=resolve(process.argv[2]||'');
const surah=Number(process.argv[3]||2);const target=String(surah+1);
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
  res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream'});res.end(await fs.readFile(path));
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+wav+'%noloop']});
try {
 const ctx=await browser.newContext({permissions:['microphone'],viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 const page=await ctx.newPage();const outside=[],errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message);});
 page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(origin+'/'))outside.push(r.url());});
 await page.goto(origin+'/');
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await page.waitForFunction(()=>document.querySelectorAll('#surahList .surah-link').length===114);
 await page.locator('[data-view-target="learning"]').click();
 await page.locator('#tilawaInstall').waitFor({state:'visible'});
 await page.locator('#tilawaDownload').click();
 await page.waitForFunction(()=>!document.getElementById('tilawaMic').disabled,null,{timeout:180000});
 await page.locator('#learningMenu').click();
 await page.locator('#surahList [data-chapter="'+surah+'"]').click();
 await page.waitForFunction(n=>document.querySelector('#learningPage .mushaf-page')?.dataset.pageNumber===String(n),surah);
 await page.locator('#learningPage').click({position:{x:195,y:350}});
 await ctx.setOffline(true);
 await page.locator('#tilawaMic').click();
 await page.waitForFunction(()=>document.getElementById('learningStatus').textContent.includes('Слушаю'),null,{timeout:30000});
 await page.evaluate(()=>{
   window.__autoMenuAppeared=!document.body.classList.contains('learning-chrome-hidden');
   const observer=new MutationObserver(records=>{
     if(!document.body.classList.contains('learning-chrome-hidden')||records.some(r=>r.oldValue&&!r.oldValue.split(/\s+/).includes('learning-chrome-hidden')))window.__autoMenuAppeared=true;
   });
   observer.observe(document.body,{attributes:true,attributeFilter:['class'],attributeOldValue:true});
 });
 const deadline=Date.now()+120000;let advanced=false, previous='';
 while(Date.now()<deadline){
  const snapshot=await page.evaluate(()=>({page:document.querySelector('#learningPage .mushaf-page')?.dataset.pageNumber,progress:document.getElementById('learningProgress').textContent,errors:document.getElementById('learningErrors').textContent,detail:window.quranTilawa.diagnostics()}));
  const str=JSON.stringify(snapshot);if(str!==previous){console.log(str);previous=str;}
  if(snapshot.page===target){advanced=true;break;}
  await new Promise(r=>setTimeout(r,1000));
 }
 assert(advanced,'Full real recording did not turn page: '+previous);
 assert.equal(await page.locator('#tilawaMic').getAttribute('aria-pressed'),'true');
 assert.equal(await page.evaluate(()=>window.__autoMenuAppeared),false,'Menu flashed during reading or page turn');
 assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
 console.log('PASS: real complete opening page recording turned to next page offline with microphone still on and no menu flash.');
}finally{await browser.close();server.close();}
