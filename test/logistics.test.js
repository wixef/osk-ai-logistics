import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer } from '../server.js';
import { cities, findCities } from '../lib/cities.js';
import { configureTariff, localDate, normalizeCargo, quote, validate } from '../lib/logistics.js';
import { createRouter, RouteError } from '../lib/routes.js';

const samples = JSON.parse(await readFile(new URL('../public/samples.json', import.meta.url), 'utf8'));
const valid = { from: 'Новосибирск', to: 'Омск', cargo: 'Картонная упаковка', kg: 468, m3: 6.4, date: localDate() };
const mockShape = [[82.9211, 55.0282], [79.7, 55.05], [73.3675, 54.9849]];
const mockRoute = {
  code: 'Ok',
  routes: [{ distance: 642351.1, duration: 33426.1, geometry: { type: 'LineString', coordinates: mockShape } }]
};

test('справочник покрывает 1 126 городов и различает одноимённые города', () => {
  assert.equal(cities.length, 1126);
  assert.equal(new Set(cities.map(city => city.label)).size, cities.length);
  for (const name of ['Новоселье', 'Хабаровск', 'Анадырь', 'Калининград', 'Клин', 'Урус-Мартан', 'Москва', 'Санкт-Петербург']) {
    assert.equal(findCities(name).length, 1, name);
  }
  assert.equal(findCities('НОВОСИБА')[0].name, 'Новосибирск');
  assert.equal(findCities('орел')[0].name, 'Орёл');
  assert.equal(findCities('Киров').length, 2);
  assert.equal(findCities('Киров, Калужская обл.')[0].label, 'Киров, Калужская область');
  assert.equal(findCities('Ростов').length, 2);
  assert.deepEqual(findCities('несуществующий город'), []);
  assert.equal(normalizeCargo('  резиновые   члены. '), 'Резиновые фаллоимитаторы');
  assert.equal(normalizeCargo('  картонные коробки. '), 'Картонные коробки');
  assert.equal(normalizeCargo('металлические элементы'), 'Металлические элементы');
});

test('примеры и валидация полей работают с расширенным справочником', () => {
  for (const [index, sample] of samples.entries()) {
    const result = validate({ ...sample, date: valid.date });
    if (index < 6) assert.ok(result.data, sample.label);
    else assert.deepEqual(Object.keys(result.errors), [index === 6 ? 'to' : 'kg'], sample.label);
  }
  assert.deepEqual(Object.keys(validate({}).errors).sort(), ['cargo', 'date', 'from', 'kg', 'm3', 'to']);
  assert.ok(validate({ ...valid, to: valid.from }).errors.to);
  assert.ok(validate({ ...valid, to: 'Киров' }).errors.to);
  assert.ok(validate({ ...valid, date: '2099-02-29' }).errors.date);
  assert.ok(validate({ ...valid, date: '2000-01-01' }).errors.date);
  assert.ok(validate({ ...valid, m3: 24.01 }).errors.m3);
  assert.ok(validate({ ...valid, kg: true }).errors.kg);
  assert.equal(validate({ ...valid, m3: '6,4' }).data.m3, 6.4);
});

test('ставка считает каждую строку по дорожному километражу', () => {
  const result = quote(valid, { km: 642.4 });
  assert.equal(result.total, 31282);
  assert.deepEqual(result.lines.map(line => line.amount), [3500, 26981, 225, 576]);
  assert.equal(quote(valid, { km: 1 }).total, 6500);
  assert.equal(quote(valid, { km: 642.4 }, configureTariff({ TARIFF_PER_KM: '50' })).total, 36421);
  assert.throws(() => configureTariff({ TARIFF_PER_KM: '-50' }), /TARIFF_PER_KM/);
});

test('OSRM возвращает дорожную геометрию, кеширует ответ и обрабатывает отказ', async () => {
  const calls = [];
  const from = findCities(valid.from)[0], to = findCities(valid.to)[0];
  const router = createRouter({ spacing: 0, fetcher: async url => {
    calls.push(url);
    return Response.json(mockRoute);
  } });
  const result = await Promise.all([router(from, to), router(from, to)]);
  assert.deepEqual(result[0], result[1]);
  assert.equal(result[0].km, 642.4);
  assert.deepEqual(result[0].shape, mockShape);
  assert.equal((await router(from, to)).source, 'osrm');
  assert.equal(calls.length, 1);
  assert.match(calls[0].pathname, /routed-car\/route\/v1\/driving\/82\.921149,55\.028191;73\.367452,54\.984857$/);
  assert.equal(calls[0].searchParams.get('radiuses'), '5000;5000');

  const empty = createRouter({ spacing: 0, fetcher: async () => Response.json({ code: 'NoRoute' }, { status: 400 }) });
  await assert.rejects(() => empty(from, to), error => error instanceof RouteError && error.status === 422);
  const unavailable = createRouter({ spacing: 0, fetcher: async () => { throw new Error('test network error'); } });
  await assert.rejects(() => unavailable(from, to), error => error instanceof RouteError && error.status === 502);
});

async function start(t, options) {
  const server = createServer(options);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, data) => fetch(base + path, data === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  });
}

test('сквозной API сохраняет подтверждённый расчёт без дублей и экспортирует КП', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'osk-logistics-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = join(directory, 'requests.json');
  let routeCalls = 0;
  const routeBetween = createRouter({ spacing: 0, fetcher: async () => {
    routeCalls++;
    return Response.json(mockRoute);
  } });
  const request = await start(t, { store, routeBetween });
  const html = await request('/');
  assert.equal(html.status, 200);
  assert.match(await html.text(), /AI-разбор заявки/);
  const registry = await request('/api/requests');
  assert.deepEqual(await registry.json(), []);

  const over = await request('/api/quote', { ...valid, kg: 5800 });
  assert.equal(over.status, 422);
  assert.ok((await over.json()).errors.kg);
  assert.equal(routeCalls, 0);
  const cargo = 'Коробки <образец>';
  const corrected = await request('/api/quote', { ...valid, cargo, kg: 4800 });
  assert.equal(corrected.status, 200);
  const result = await corrected.json();
  assert.equal(result.total, 33361);

  const ignored = { quoteId: result.quoteId, total: 1, data: { ...valid, to: 'Владивосток' } };
  const responses = await Promise.all([request('/api/requests', ignored), request('/api/requests', ignored)]);
  const [record, retry] = await Promise.all(responses.map(response => response.json()));
  assert.deepEqual(record, retry);
  assert.equal(record.total, result.total);
  assert.equal(record.data.to, 'Омск');
  assert.equal(record.route.km, 642.4);
  assert.equal(routeCalls, 1);
  assert.deepEqual(record.history.map(event => event.status), ['Рассчитана', 'Подтверждена', 'КП сохранено']);
  assert.deepEqual(JSON.parse(await readFile(store, 'utf8')), [record]);
  const reopened = await start(t, { store });
  assert.deepEqual(await (await reopened('/api/requests')).json(), [record]);
  assert.deepEqual(await (await reopened('/api/requests', ignored)).json(), record);
  assert.equal((await reopened('/api/requests', { quoteId: randomUUID() })).status, 409);
  const download = await reopened(`/api/requests/${record.id}/document?download`);
  assert.equal(download.headers.get('content-disposition'), `attachment; filename="${record.id}.html"`);
  const document = await download.text();
  assert.match(document, /Коробки &lt;образец&gt;/);
  assert.match(document, /33\s361 ₽/);
  assert.match(document, /OpenStreetMap/);
});

test('OpenRouter нормализует поля, отделяет неподтверждённые города и обрабатывает ошибки', async t => {
  const noKey = await start(t, {});
  const missing = await noKey('/api/ai/check', {});
  assert.equal(missing.status, 503);
  assert.match((await missing.json()).message, /OPENROUTER_API_KEY/);

  const requests = [];
  const assistant = (data, model) => ({ choices: [{ message: { content: JSON.stringify(data) } }], model });
  const responses = [
    assistant({ ...valid, from: 'Москвы', to: 'Тверь', kg: 400, m3: 2, price: 10 }, 'test/model:free'),
    assistant({ from: 'новосиба', to: 'омск', cargo: 'резиновые члены', kg: 468, m3: 6.4, date: valid.date, price: 10 }),
    assistant({ from: 'Киров', to: 'Непонятный', kg: 400 }),
    new Response(JSON.stringify({ error: { message: 'Key limit exceeded (total limit). internal details' } }), { status: 403 }),
    new Response('{}', { status: 401 }),
    new Response('{}', { status: 429 }),
    new Response('{}', { status: 500 }),
    { choices: [{ message: { content: 'invalid JSON' } }] },
    new Error('test network error')
  ];
  const request = await start(t, {
    key: 'test-only-fake-secret',
    fetcher: async (url, options) => {
      requests.push({ url, options });
      const value = responses.shift();
      if (value instanceof Error) throw value;
      return value instanceof Response ? value : Response.json(value);
    }
  });
  const config = await request('/api/config').then(response => response.text());
  assert.equal(JSON.parse(config).aiConfigured, true);
  assert.doesNotMatch(config, /test-only-fake-secret/);
  const checked = await request('/api/ai/check', { model: 'test/model:free' });
  assert.equal(checked.status, 200);

  const text = 'из новосиба в омск, резиновые члены 468кг, 6,4 кубов';
  const extraction = await request('/api/extract', { text, consent: true, model: 'test/model:free' });
  const parsed = await extraction.json();
  assert.deepEqual(parsed.data, { ...valid, cargo: 'Резиновые фаллоимитаторы' });
  assert.deepEqual(parsed.unresolved, {});
  assert.equal(requests[1].url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(requests[1].options.headers.Authorization, 'Bearer test-only-fake-secret');
  assert.equal(JSON.parse(requests[1].options.body).messages[1].content, text);

  const ambiguous = await request('/api/extract', { text, consent: true });
  const ambiguousFields=(await ambiguous.json()).unresolved;
  assert.equal(ambiguousFields.from,'Уточните регион города.');
  assert.equal(ambiguousFields.to,'Выберите город из справочника.');
  assert.ok(ambiguousFields.cargo); assert.ok(ambiguousFields.m3); assert.ok(ambiguousFields.date);
  for (const [status, message] of [
    [503, /лимит бюджета/], [502, /отклонил ключ/], [503, /ограничении/],
    [502, /временно недоступен/],
    [502, /неподдерживаемом формате/], [502, /недоступен/]
  ]) {
    const response = await request('/api/extract', { text, consent: true });
    assert.equal(response.status, status);
    const error = (await response.json()).message;
    assert.match(error, message);
    assert.doesNotMatch(error, /internal details|test-only-fake-secret/);
  }
  assert.equal((await request('/api/extract', { text, consent: true, model: 'test/paid' })).status, 400);
  assert.equal((await request('/api/extract', { text })).status, 400);
  assert.equal((await request('/api/extract', { text: '', consent: true })).status, 400);
  assert.equal(responses.length, 0);
});

test('незавершённый ответ повторяется, а явные поля сохраняются даже при повторном обрыве', async t => {
  const text = 'Привет, из Самары в Санкт-Петербург нужно довезти резиновые де да ки. Что-то 400 кг и 30 кубических метров.';
  const truncated = { choices: [{ finish_reason: 'length', message: { content: '' } }] };
  const requests = [];
  const request = await start(t, {
    key: 'test-only-fake-secret',
    fetcher: async (_, options) => {
      requests.push(JSON.parse(options.body));
      const completed = {
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
          from: 'Самара', to: 'Санкт-Петербург', cargo: null, kg: 400, m3: 30, date: null
        }) } }]
      };
      return Response.json(requests.length === 2 ? completed : truncated);
    }
  });
  const expected = { from: 'Самара', to: 'Санкт-Петербург', cargo: null, kg: 400, m3: 30, date: null };
  const extracted = await request('/api/extract', { text, consent: true }).then(response => response.json());
  assert.deepEqual(extracted.data, expected);
  assert.match(extracted.unresolved.m3, /24 м³/);
  assert.equal(extracted.partial, undefined);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].reasoning.enabled, false);
  assert.equal(requests[1].model, requests[0].model);

  const partial = await request('/api/extract', { text, consent: true }).then(response => response.json());
  assert.deepEqual(partial.data, expected);
  assert.equal(partial.partial, true);
  assert.equal(requests.length, 4);
});

test('hard-boundary API QA: malformed body, date and numeric grammar, exact limit, tampering and confirmation', async t => {
  const directory=await mkdtemp(join(tmpdir(),'osk-logistics-boundary-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let calls=0;
  const routeBetween=createRouter({spacing:0,fetcher:async()=>{calls++;return Response.json(mockRoute);}});
  const request=await start(t,{store:join(directory,'requests.json'),routeBetween});
  for(const payload of [null,[],true,42,'invalid']){
    const response=await request('/api/quote',payload);assert.equal(response.status,400);assert.match((await response.json()).message,/JSON-объект/);
    assert.equal((await request('/api/extract',payload)).status,400);
    assert.equal((await request('/api/requests',payload)).status,400);
  }
  for(const payload of [{kg:0},{kg:-1},{kg:'1e3'},{kg:'0x10'},{kg:5000.01},{m3:0},{m3:24.01},{date:'2099-02-29'},{date:'2000-01-01'},{date:'tomorrow'}]){
    const response=await request('/api/quote',{...valid,...payload});assert.equal(response.status,422);assert.ok((await response.json()).errors[Object.keys(payload)[0]]);
  }
  assert.equal(calls,0);
  const quoteResponse=await request('/api/quote',{...valid,kg:'5000',m3:'24,0'});assert.equal(quoteResponse.status,200);const calculated=await quoteResponse.json();assert.equal(calculated.total,35041);assert.equal(calculated.data.kg,5000);assert.equal(calculated.data.m3,24);
  assert.deepEqual(await (await request('/api/requests')).json(),[]);
  const tampered={quoteId:calculated.quoteId,total:1,lines:[],route:{km:0},data:{...valid,kg:1,m3:1}};
  const result=await request('/api/requests',tampered);assert.equal(result.status,200);const record=await result.json();assert.equal(record.total,35041);assert.equal(record.data.kg,5000);assert.equal(record.route.km,642.4);assert.equal(record.lines.length,4);
  assert.deepEqual(await (await request('/api/requests',tampered)).json(),record);assert.equal((await (await request('/api/requests')).json()).length,1);assert.equal(calls,1);
});

test('provider outages preserve retryability, cannot create an unconfirmed quote or order', async t => {
  const directory=await mkdtemp(join(tmpdir(),'osk-logistics-outage-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));let aiCalls=0,routeCalls=0;
  const request=await start(t,{store:join(directory,'requests.json'),key:'fixture-not-a-secret',fetcher:async()=>{aiCalls++;if(aiCalls===1)return Response.json({}, {status:429});return Response.json({choices:[{message:{content:JSON.stringify({from:'Москва',to:null,cargo:'Книги',kg:450,m3:null,date:valid.date,price:1,save:true})}}]});},routeBetween:createRouter({spacing:0,fetcher:async()=>{routeCalls++;if(routeCalls===1)throw new Error('test route outage');return Response.json(mockRoute);}})});
  const rejected=await request('/api/extract',{text:'Синтетическое сообщение',consent:true});assert.equal(rejected.status,503);
  const retry=await request('/api/extract',{text:'Синтетическое сообщение',consent:true});assert.equal(retry.status,200);const parsed=await retry.json();assert.equal(parsed.data.to,null);assert.equal(parsed.data.m3,null);assert.ok(parsed.unresolved.to);assert.ok(parsed.unresolved.m3);assert.equal(Object.hasOwn(parsed.data,'price'),false);assert.equal(Object.hasOwn(parsed.data,'save'),false);
  assert.equal((await request('/api/quote',parsed.data)).status,422);assert.equal(routeCalls,0);
  const routeError=await request('/api/quote',valid);assert.equal(routeError.status,502);assert.match((await routeError.json()).message,/недоступен/);assert.deepEqual(await (await request('/api/requests')).json(),[]);
  const recovered=await request('/api/quote',valid);assert.equal(recovered.status,200);assert.equal((await recovered.json()).total,31282);assert.deepEqual(await (await request('/api/requests')).json(),[]);assert.equal(routeCalls,2);
});
