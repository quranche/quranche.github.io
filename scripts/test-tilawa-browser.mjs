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
 const ctx=await browser.newContext({permissions:['microphone']});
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
 await page.locator('#tilawaMic').click();
 await page.waitForFunction(()=>document.getElementById('learningStatus').textContent.includes('Слушаю'),null,{timeout:30000});
 await page.locator('#tilawaMic').click();
 await page.waitForFunction(()=>document.getElementById('tilawaMic').getAttribute('aria-pressed')==='false');
 console.log('Microphone start/stop OK (synthetic microphone, not recitation)');
 await ctx.setOffline(true);
 await page.reload();
 await page.waitForFunction(()=>document.querySelectorAll('#surahList .surah-link').length===114);
 await page.locator('[data-view-target="learning"]').click();
 await page.waitForFunction(()=>document.getElementById('tilawaMic').disabled===false,null,{timeout:180000});
 assert.equal(await page.locator('#tilawaInstall').isVisible(),false);
 assert.equal(await page.locator('#learningPage .mushaf-page').count(),1);
 assert.deepEqual(outside,[],'Unexpected external requests');
 assert.deepEqual(errors,[],'Uncaught browser errors');
 console.log('Offline restart and model warmup OK, no external HTTP requests');
}finally{await browser.close();server.close();}
