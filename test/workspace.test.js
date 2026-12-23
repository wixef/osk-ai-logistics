import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { api, documentUrl } from '../docs/workspace/workspace-api.js';

test('изолированный сценарий Pages: фиксированный пример, проверка, правка и подтверждение', async () => {
  const text='привет! выгрузка в омске, забирать из новосиба. картонные каробки, веса 468кг, объём 6,4 куба. отправим через три дня';
  assert.deepEqual(await api('/api/requests'), []);
  await assert.rejects(api('/api/extract',{text,consent:false}),/подготовленный/);
  await assert.rejects(api('/api/extract',{text:'произвольная заявка',consent:true}),/подготовленный/);
  await assert.rejects(api('/api/ai/check',{}),/локальном MVP/);
  const parsed=await api('/api/extract',{text,consent:true});
  assert.equal(parsed.source,'fixture');
  assert.equal(Object.keys(parsed.data).length,6);
  await assert.rejects(api('/api/quote',{...parsed.data,kg:5800}), e=>e.status===422&&Boolean(e.fields.kg));
  await assert.rejects(api('/api/quote',{...parsed.data,to:''}), e=>e.status===422&&Boolean(e.fields.to));
  const quoted=await api('/api/quote',{...parsed.data,kg:480});
  assert.equal(quoted.total,31287);
  assert.deepEqual(await api('/api/requests'), []);
  const record=await api('/api/requests',{quoteId:quoted.quoteId,total:1});
  assert.equal(record.total,quoted.total);
  assert.deepEqual(await api('/api/requests',{quoteId:quoted.quoteId}),record);
  assert.equal(record.history.length,3);
  const url=documentUrl(record); const html=await (await fetch(url)).text(); URL.revokeObjectURL(url);
  assert.match(html,/тестовые данные/); assert.doesNotMatch(html,/DEMO|демо/i); assert.match(html,/31287/);
});
test('Pages assets use repository-relative URLs and scenario has no network provider implementation', async () => {
  const base=new URL('../docs/workspace/',import.meta.url);
  const [html,css,js]=await Promise.all(['index.html','styles.css','app.js'].map(name=>readFile(new URL(name,base),'utf8')));
  assert.doesNotMatch(html,/(?:href|src)="\//);
  assert.doesNotMatch(css,/url\(['"]?\//);
  assert.doesNotMatch(js,/await fetch\(/);
  assert.match(html,/Интерактивный сценарий/); assert.doesNotMatch(html,/DEMO|демо/i);
});

test('prepared missing-destination and overload scenarios require human correction', async () => {
 const samples=await api('/samples.json'); assert.equal(samples.length,3);
 const incomplete=await api('/api/extract',{text:samples[1].sourceText,consent:true});assert.equal(incomplete.data.to,null);assert.ok(incomplete.unresolved.to);
 await assert.rejects(api('/api/quote',incomplete.data),e=>e.status===422&&Boolean(e.fields.to));
 const resolved=await api('/api/quote',{...incomplete.data,to:'Тверь'});assert.equal(resolved.route.source,'fixture');assert.equal(resolved.route.km,176);assert.equal(resolved.total,11468);
 const overloaded=await api('/api/extract',{text:samples[2].sourceText,consent:true});assert.ok(overloaded.unresolved.kg);
 await assert.rejects(api('/api/quote',overloaded.data),e=>e.status===422&&Boolean(e.fields.kg));
 const corrected=await api('/api/quote',{...overloaded.data,kg:4800});assert.equal(corrected.total,14276);
});

test('visual assets preserve strictly neutral grayscale color channels', async () => {
  const base=new URL('../docs/workspace/',import.meta.url);
  for(const name of ['styles.css','app.js','index.html','osk-logistics-mark.svg']) {
    const source=await readFile(new URL(name,base),'utf8');
    const colors=source.matchAll(/#([\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\da-f])/gi);
    for (const [,hex] of colors) {const color=hex.length<=4?hex.split('').map(c=>c+c).join(''):hex;assert.equal(color.slice(0,2).toLowerCase(),color.slice(2,4).toLowerCase(),`${name} #${hex}`);assert.equal(color.slice(0,2).toLowerCase(),color.slice(4,6).toLowerCase(),`${name} #${hex}`);}
  }
});

test('public interactive adapter rejects malformed / invalid decimals and isolates returned quote snapshots', async () => {
  const cases=await api('/samples.json');const parsed=await api('/api/extract',{text:cases[0].sourceText,consent:true});
  for(const bad of [null,[],1,'x'])await assert.rejects(api('/api/quote',bad),e=>e.status===400);
  await assert.rejects(api('/api/extract',{text:123,consent:true}),e=>e.status===400);
  for(const bad of [{kg:'1e3'},{kg:'0x10'},{kg:0},{cargo:null},{m3:0},{date:'2099-02-29'}])await assert.rejects(api('/api/quote',{...parsed.data,...bad}),e=>e.status===422&&Boolean(e.fields[Object.keys(bad)[0]]));
  const calculated=await api('/api/quote',{...parsed.data,kg:'5000',m3:'24,0'});assert.equal(calculated.total,35041);
  calculated.total=1;calculated.data.kg=1;const saved=await api('/api/requests',{quoteId:calculated.quoteId,total:1});assert.equal(saved.total,35041);assert.equal(saved.data.kg,5000);
  saved.total=1;const retried=await api('/api/requests',{quoteId:calculated.quoteId});assert.equal(retried.total,35041);
});
