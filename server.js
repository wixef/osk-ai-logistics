import http from 'node:http';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { cityCatalog } from './lib/cities.js';
import { configureTariff, localDate, quote, tariff, validate } from './lib/logistics.js';
import { defaultModel, extract, modelPattern, ProviderError } from './lib/openrouter.js';
import { createRouter, RouteError } from './lib/routes.js';

const root = dirname(fileURLToPath(import.meta.url));
const json = (res, status, value) => respond(res, status, 'application/json; charset=utf-8', JSON.stringify(value));
const assets = new Map([
  ['/', ['index.html', 'text/html']], ['/styles.css', ['styles.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']], ['/samples.json', ['samples.json', 'application/json']],
  ['/osk-logistics-mark.svg', ['osk-logistics-mark.svg', 'image/svg+xml']]
]);
const css = "body{font:15px system-ui;color:#171717;max-width:760px;margin:48px auto;padding:0 24px}header{border-bottom:3px solid #171717;padding-bottom:22px}h1{font-size:30px;margin:10px 0}dl{display:grid;grid-template-columns:minmax(90px,145px) 1fr;gap:12px;margin:25px 0}dd{margin:0}table{width:100%;border-collapse:collapse}td{padding:9px 0;border-bottom:1px solid #ddd}td:last-child{text-align:right}tfoot{font-weight:bold;font-size:19px}small{display:block;color:#444;margin-top:22px}@media(max-width:420px){body{margin:20px auto;padding:0 12px}h1{font-size:22px;overflow-wrap:anywhere}dl{grid-template-columns:1fr;gap:4px}dd{margin:0 0 10px;overflow-wrap:anywhere}td{overflow-wrap:anywhere}td+td{white-space:nowrap;padding-left:8px}}@media print{body{margin:0 auto}}";
const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const rub = value => `${value.toLocaleString('ru-RU')} ₽`;
const documentDate = date => date.split('-').reverse().join('.');

function documentHtml(record) {
  const { id, data, route, lines, total } = record;
  const note = route.source === 'osrm'
    ? 'Дорожное расстояние рассчитано между центрами городов. Источник: OSRM / <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>. Ставка уточняется после подтверждения адресов и условий перевозки.'
    : 'Архивное предложение. Расстояние рассчитано по внутреннему справочнику.';
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Коммерческое предложение ${id}</title><style>${css}</style></head>
  <body><header><strong>OSK / AI LOGISTICS</strong><h1>Коммерческое предложение</h1><span>Заявка ${id}</span></header>
  <dl><dt>Маршрут</dt><dd>${route.stops.map(escapeHtml).join(' → ')} · ${route.km.toLocaleString('ru-RU')} км</dd>
  <dt>Груз</dt><dd>${escapeHtml(data.cargo)}</dd><dt>Масса и объём</dt><dd>${data.kg.toLocaleString('ru-RU')} кг · ${data.m3.toLocaleString('ru-RU')} м³</dd>
  <dt>Дата отправления</dt><dd>${documentDate(data.date)}</dd></dl>
  <table aria-label="Расчёт стоимости"><tbody>${lines.map(line => `<tr><td>${escapeHtml(line.label)}</td><td>${rub(line.amount)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Итого</td><td>${rub(total)}</td></tr></tfoot></table>
  <small>Расчётное предложение; демонстрационные ставки, если не заменены ставками перевозчика. Не является подтверждённым тарифом перевозчика.</small><small>${note}</small></body></html>`;
}

function respond(res, status, type, body, extra = {}) {
  res.writeHead(status, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
    ...extra
  });
  res.end(body);
}

async function body(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new ProviderError('Ожидаются данные в формате JSON.', 415);
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= 16_384) chunks.push(chunk);
  }
  if (size > 16_384) throw new ProviderError('Слишком большой запрос.', 413);
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new ProviderError('Ожидается JSON-объект.', 400);
  }
}

function readRecords(store) {
  try {
    return JSON.parse(readFileSync(store, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function saveRecord(store, quoteId, draft) {
  const records = readRecords(store);
  const existing = records.find(record => record.requestId === quoteId);
  if (existing) return existing;
  if (!draft || draft.expires <= Date.now()) {
    throw new ProviderError('Расчёт устарел. Рассчитайте заявку заново.', 409);
  }
  if (draft.result.data.date < localDate()) {
    return { errors: { date: 'Дата отправления уже прошла. Выберите новую дату.' } };
  }
  const { shape, ...route } = draft.result.route;
  const now = new Date().toISOString();
  const record = {
    ...draft.result,
    route,
    requestId: quoteId,
    id: `LG-${String(records.length + 1).padStart(4, '0')}`,
    history: [
      { status: 'Рассчитана', at: draft.quotedAt },
      { status: 'Подтверждена', at: now },
      { status: 'КП сохранено', at: now }
    ]
  };
  mkdirSync(dirname(store), { recursive: true });
  writeFileSync(`${store}.tmp`, JSON.stringify([record, ...records], null, 2), { mode: 0o600 });
  renameSync(`${store}.tmp`, store);
  return record;
}

export function createServer({
  store = resolve(root, 'data/requests.json'), key = '', model = defaultModel, fetcher,
  host = '127.0.0.1', routeBetween = createRouter(), rates = tariff
} = {}) {
  const drafts = new Map();
  return http.createServer(async (req, res) => {
    try {
      const authority = new URL(`http://${req.headers.host}`);
      if (![host, 'localhost', '127.0.0.1', '[::1]'].includes(authority.hostname)
        || (req.headers.origin && req.headers.origin !== authority.origin)) {
        return json(res, 403, { message: 'Запрос должен исходить из локального интерфейса.' });
      }
      const url = new URL(req.url, authority);
      const path = url.pathname;
      if (req.method === 'GET') {
        if (assets.has(path)) {
          const [name, type] = assets.get(path);
          return respond(res, 200, type.startsWith('image/') ? type : `${type}; charset=utf-8`, readFileSync(resolve(root, 'public', name)));
        }
        if (path === '/api/config') return json(res, 200, { cities: cityCatalog, tariff: rates, today: localDate(), aiConfigured: Boolean(key), model });
        if (path === '/api/requests') return json(res, 200, readRecords(store));
        const match = /^\/api\/requests\/(LG-\d+)\/document$/.exec(path);
        if (match) {
          const record = readRecords(store).find(item => item.id === match[1]);
          if (record) {
            const extra = url.searchParams.has('download') ? { 'Content-Disposition': `attachment; filename="${record.id}.html"` } : {};
            return respond(res, 200, 'text/html; charset=utf-8', documentHtml(record), extra);
          }
        }
      }
      if (req.method === 'POST' && path === '/api/quote') {
        const { data, places, errors } = validate(await body(req));
        if (errors) return json(res, 422, { errors });
        const result = quote(data, await routeBetween(places.from, places.to), rates);
        const quoteId = randomUUID();
        const quotedAt = new Date().toISOString();
        drafts.set(quoteId, { result, quotedAt, expires: Date.now() + 60 * 60 * 1000 });
        if (drafts.size > 256) drafts.delete(drafts.keys().next().value);
        return json(res, 200, { ...result, quoteId, quotedAt });
      }
      if (req.method === 'POST' && path === '/api/requests') {
        const { quoteId } = await body(req);
        if (typeof quoteId !== 'string' || !/^[\da-f-]{36}$/i.test(quoteId)) {
          return json(res, 400, { message: 'Рассчитайте заявку перед сохранением.' });
        }
        const result = saveRecord(store, quoteId, drafts.get(quoteId));
        drafts.delete(quoteId);
        return json(res, result.errors ? 422 : 200, result);
      }
      if (req.method === 'POST' && ['/api/extract', '/api/ai/check'].includes(path)) {
        const input = await body(req);
        const selected = input.model ?? model;
        if (typeof selected !== 'string' || selected.length > 120 || !modelPattern.test(selected)) {
          return json(res, 400, { message: 'Разрешены только бесплатные модели в формате провайдер/модель:free.' });
        }
        const checking = path === '/api/ai/check';
        if (!checking && input.consent !== true) return json(res, 400, { message: 'Подтвердите отправку текста в OpenRouter.' });
        const sample = 'Из Москвы в Тверь нужно отвезти коробки с бумагой, 400 кг и 2 м³, завтра.';
        const source = checking ? sample : input.text;
        if (typeof source !== 'string' || !source.trim() || source.length > 3000) {
          return json(res, 400, { message: 'Введите текст заявки длиной от 1 до 3000 символов.' });
        }
        const result = await extract({ text: source.trim(), model: selected, key, fetcher });
        if (checking) {
          const { from, to, kg, m3 } = result.data;
          if (result.partial || from !== 'Москва' || to !== 'Тверь' || Number(kg) !== 400 || Number(m3) !== 2) {
            return json(res, 502, { message: 'Модель ответила, но неверно разобрала контрольную заявку.' });
          }
          return json(res, 200, { model: result.model });
        }
        return json(res, 200, result);
      }
      return json(res, 404, { message: 'Страница не найдена.' });
    } catch (error) {
      if (error instanceof ProviderError || error instanceof RouteError) return json(res, error.status, { message: error.message });
      console.error('Ошибка обработки запроса:', error.code ?? error.name);
      return json(res, 500, { message: 'Сервер не смог обработать запрос. Повторите попытку.' });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3177);
  const key = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.OPENROUTER_MODEL?.trim() || defaultModel;
  const routeBetween = createRouter({ baseUrl: process.env.OSRM_BASE_URL?.trim() || undefined });
  const rates = configureTariff(process.env);
  createServer({ key, model, host, routeBetween, rates }).listen(port, host, () => console.log(`OSK AI Logistics · http://${host}:${port}`));
}
