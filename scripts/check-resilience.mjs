// Optional real-browser failure scenario. Uses an isolated server, no user data or external providers.
import assert from 'node:assert/strict';
import { createServer } from '../server.js';
import { createRouter } from '../lib/routes.js';
import { localDate } from '../lib/logistics.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const moduleName=process.env.PLAYWRIGHT_MODULE;
const { chromium }=await import(moduleName?pathToFileURL(moduleName).href:'playwright');
const points=[[82.9211,55.0282],[73.3675,54.9849]];
const browser=await chromium.launch();
try {
 for(const width of [390,1280]) {
  const dir=await mkdtemp(join(tmpdir(),'osk-logistics-resilience-'));let aiCalls=0,routeCalls=0;
  const server=createServer({store:join(dir,'requests.json'),key:'fixture-not-a-secret',fetcher:async()=>{
   if(++aiCalls===1)return Response.json({}, {status:429});
   return Response.json({choices:[{message:{content:JSON.stringify({from:'Новосибирск',to:null,cargo:'Картонные коробки',kg:5000,m3:null,date:localDate(),price:1,save:true})}}]});
  },routeBetween:createRouter({spacing:0,fetcher:async()=>{if(++routeCalls===1)throw new Error('test OSRM outage');return Response.json({code:'Ok',routes:[{distance:642400,duration:33420,geometry:{type:'LineString',coordinates:points}}]});}})});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url=`http://127.0.0.1:${server.address().port}/`;
  const page=await browser.newPage({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390});page.setDefaultTimeout(6000);
  try {
   await page.goto(url);await page.waitForFunction(()=>document.querySelector('#metric-cities').textContent!=='—');
   await page.locator('#samples-open').click();await page.locator('#samples-list button').first().click();const draft=await page.locator('#cargo').inputValue();
   await page.locator('#text-example').click();await page.locator('#ai-consent').check();await page.locator('#extract').click();await page.waitForFunction(()=>document.querySelector('#ai-feedback').dataset.error==='true');assert.match(await page.locator('#ai-feedback').innerText(),/ограничении/);assert.equal(await page.locator('#cargo').inputValue(),draft);
   await page.locator('#ai-consent').check();await page.locator('#extract').click();await page.waitForFunction(()=>document.querySelector('#error-to').textContent.length>0&&document.querySelector('#error-m3').textContent.length>0);assert.equal(await page.locator('#kg').inputValue(),'5000');assert.equal(await page.locator('#to').inputValue(),'');assert.equal(await page.locator('#m3').inputValue(),'');assert.equal(await page.locator('#to').getAttribute('aria-invalid'),'true');
   await page.locator('#calculate').click();await page.locator('#error-to').waitFor({state:'visible'});assert.equal(routeCalls,0);
   await page.locator('#to').fill('Омск');await page.locator('#m3').fill('24');await page.locator('#calculate').click();await page.waitForFunction(()=>document.querySelector('#form-feedback').dataset.error==='true'&&document.querySelector('#form-feedback').textContent.includes('недоступен'));assert.equal(await page.locator('#kg').inputValue(),'5000');assert.equal(await page.locator('#m3').inputValue(),'24');assert.equal(await page.locator('#to').inputValue(),'Омск');assert.equal(await page.locator('#result-empty').isVisible(),true);
   await page.locator('#calculate').click();await page.locator('#quote-total').waitFor({state:'visible'});assert.match(await page.locator('#quote-total').innerText(),/35\s041/);assert.equal(await page.locator('#metric-count').innerText(),'0');
   await page.locator('#save').click();await page.locator('#document-dialog').waitFor();await page.locator('#preview').contentFrame().locator('h1').waitFor();await page.locator('#document-dialog .close-dialog').click();assert.equal(await page.locator('#metric-count').innerText(),'1');assert.equal(aiCalls,2);assert.equal(routeCalls,2);
   console.log(`QA ${width}px: 429→retry, missing fields highlighted, 502→retry, 5000kg/24m³, 35041 RUB, explicit save=1; OK`);
  } finally {await page.close();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});}
 }
} finally {await browser.close();}
