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
