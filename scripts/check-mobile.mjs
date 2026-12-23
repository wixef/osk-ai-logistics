// Optional real-browser regression: npm install --no-save playwright; npx playwright install chromium
// A preinstalled Playwright may be selected via PLAYWRIGHT_MODULE and PLAYWRIGHT_BROWSERS_PATH.
import assert from 'node:assert/strict';
import { createServer } from '../server.js';
import { localDate } from '../lib/logistics.js';
import { createServer as httpServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const moduleName=process.env.PLAYWRIGHT_MODULE;
const { chromium }=await import(moduleName ? pathToFileURL(moduleName).href : 'playwright');
const dir=await mkdtemp(join(tmpdir(),'osk-logistics-mobile-'));
const date=new Date(`${localDate()}T00:00:00Z`);date.setUTCDate(date.getUTCDate()+3);
const fixture={from:'Новосибирск',to:'Омск',cargo:'Картонные коробки',kg:468,m3:6.4,date:date.toISOString().slice(0,10)};
const points=[[82.9211,55.0282],[73.3675,54.9849]];
const server=createServer({store:join(dir,'requests.json'),key:'fixture-not-a-secret',fetcher:async()=>Response.json({model:'fixture/model:free',choices:[{message:{content:JSON.stringify(fixture)}}]}),routeBetween:async()=>({source:'osrm',km:642.4,minutes:557,stops:[fixture.from,fixture.to],points,shape:points})});
const assets=new Set(['index.html','app.js','styles.css','config.js','workspace-api.js','osk-logistics-mark.svg']);
const workspace=httpServer(async(req,res)=>{const name=req.url?.replace(/^\/workspace\//,'')||'index.html';if(!assets.has(name)){res.writeHead(404).end();return;}const contentType={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'}[extname(name)];res.writeHead(200,{'Content-Type':contentType}).end(await readFile(new URL(`../docs/workspace/${name}`,import.meta.url)));});
const listen=async s=>{await new Promise((ok,fail)=>{s.once('error',fail);s.listen(0,'127.0.0.1',ok);});return `http://127.0.0.1:${s.address().port}`;};
let browser;
try {
 const urls=[['workspace',`${await listen(workspace)}/workspace/`],['local',`${await listen(server)}/`]];
 browser=await chromium.launch();
 for(const [mode,url] of urls) for(const width of [320,360,375,390,430,1280]) {
  const mobile=width<=430;
  const page=await browser.newPage({viewport:{width,height:844},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1});
  page.setDefaultTimeout(6000);
  const press=locator=>mobile?locator.tap():locator.click();
  try {
   await page.goto(url);await page.waitForFunction(()=>document.querySelector('#metric-cities').textContent!=='—');
   const baseline=await page.evaluate(()=>[innerWidth,document.documentElement.clientWidth,document.documentElement.scrollWidth]);
   assert.deepEqual(baseline,[width,width,width],`${mode} ${width}px viewport`);
   await press(page.locator('#tariff-open'));await page.locator('#tariff-dialog').waitFor({state:'visible'});await press(page.locator('#tariff-dialog .close-dialog'));
   if(mode==='local'){await press(page.locator('#settings-open'));await page.locator('#settings-dialog').waitFor({state:'visible'});await press(page.locator('#settings-dialog .close-dialog'));}
   await press(page.locator('#samples-open'));await press(page.locator('#samples-list button').last());await press(page.locator('#calculate'));await page.locator('#error-kg').waitFor({state:'visible'});
   if(mode==='workspace') {
    await press(page.getByRole('button',{name:'Нет назначения',exact:true}));await page.locator('#ai-consent').check();await press(page.locator('#extract'));await page.locator('#error-to').waitFor({state:'visible'});assert.equal(await page.locator('#to').inputValue(),'');
    await press(page.locator('#calculate'));await page.locator('#error-to').waitFor({state:'visible'});await page.locator('#to').fill('Тверь');await press(page.locator('#calculate'));await page.locator('#quote-total').waitFor({state:'visible'});assert.match(await page.locator('#quote-total').innerText(),/11\s468/);
    await press(page.getByRole('button',{name:'Перегруз',exact:true}));await page.locator('#ai-consent').check();await press(page.locator('#extract'));await page.locator('#error-kg').waitFor({state:'visible'});await press(page.locator('#calculate'));await page.locator('#error-kg').waitFor({state:'visible'});await page.locator('#kg').fill('4800');await press(page.locator('#calculate'));await page.locator('#quote-total').waitFor({state:'visible'});assert.match(await page.locator('#quote-total').innerText(),/14\s276/);
   }
   await press(page.locator('#text-example'));await page.locator('#ai-consent').check();await press(page.locator('#extract'));await page.waitForFunction(()=>document.querySelector('#kg').value==='468');
   // Human review and edit before quote.
   await page.locator('#kg').fill('480');await press(page.locator('#calculate'));await page.locator('#quote-total').waitFor({state:'visible'});assert.match(await page.locator('#quote-total').innerText(),/31\s287/);assert.equal(await page.locator('.workflow li[aria-current=step]').getAttribute('data-step'),'quote');assert.equal(await page.locator('.capacity progress').count(),2);assert.equal(await page.locator('#cost-lines .cost-bar').count(),4);
   await press(page.locator('#save'));await page.locator('#document-dialog').waitFor();await page.locator('#preview').contentFrame().locator('h1').waitFor();
   const result=await page.evaluate(()=>{const d=document.querySelector('#document-dialog'),f=document.querySelector('#preview');return {documentWidth:document.documentElement.scrollWidth,dialogWidth:d.clientWidth,dialogScroll:d.scrollWidth,frameWidth:f.clientWidth,frameScroll:f.contentDocument.documentElement.scrollWidth,buttonHeights:[...d.querySelectorAll('a.button')].map(e=>e.getBoundingClientRect().height),cardWidth:document.querySelector('.registry tbody tr').getBoundingClientRect().width};});
   assert.equal(result.documentWidth,width);assert.equal(result.dialogWidth,result.dialogScroll);assert.equal(result.frameWidth,result.frameScroll);if(mobile)assert.ok(result.buttonHeights.every(height=>height>=44));
   await press(page.locator('#document-dialog .close-dialog'));await press(page.locator('#records tr:first-child button'));await page.locator('#document-dialog').waitFor();
   console.log(`${mode} ${width}px: viewport=${baseline.join('/')}, dialog=${result.dialogWidth}/${result.dialogScroll}, iframe=${result.frameWidth}/${result.frameScroll}, scenario=OK`);
  } finally { await page.close(); }
 }
} finally { await browser?.close();for(const s of [server,workspace])if(s.listening)await new Promise(ok=>s.close(ok));await rm(dir,{recursive:true,force:true}); }
