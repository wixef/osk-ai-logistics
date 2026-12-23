import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { cityCatalog } from '../lib/cities.js';
import { tariff } from '../lib/logistics.js';
const out = new URL('../docs/demo/', import.meta.url);
const src = new URL('../public/', import.meta.url);
await mkdir(out, { recursive: true });
for (const name of ['styles.css', 'osk-logistics-mark.svg']) await copyFile(new URL(name,src), new URL(name,out));
const html=(await readFile(new URL('index.html',src),'utf8'))
 .replaceAll('href="/', 'href="./').replaceAll('src="/', 'src="./')
 .replace('<div class="page-heading">','<p class="demo-banner" role="note"><strong>Демонстрационный режим.</strong> Синтетическая заявка, заранее заданный результат извлечения и учебное расстояние. OpenRouter / OSRM не вызываются; история хранится только в этой вкладке.</p><div class="page-heading">')
 .replace('AI-разбор заявки','Пример результата AI-разбора').replace('Вставьте обезличенный текст заявки.','Выберите фиксированный пример. Произвольный текст не обрабатывается.')
 .replace('Разрешаю отправить этот обезличенный текст в OpenRouter.','Понимаю, что это синтетический пример, а не ответ модели.').replace('Заполнить поля','Показать пример полей')
 .replace('Автомаршрут','Учебный маршрут').replace('На карте ','')
 .replace('Расчётная стоимость (пример ставок)','Учебная стоимость').replace('Расчёт по дорожному маршруту между центрами городов.','Учебное расстояние фиксировано.');
await writeFile(new URL('index.html',out),html);
await writeFile(new URL('../index.html',out),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0; url=./demo/"><title>OSK AI Logistics demo</title><a href="./demo/">Открыть демо OSK AI Logistics</a>');
const app=(await readFile(new URL('app.js',src),'utf8'))
 .replace(/async function api\(url, data\) \{[\s\S]*?\n\}\n\nfunction feedback/, 'function feedback')
 .replace("const $ =", "import { api, documentUrl } from './demo-api.js';\nconst $ =")
 .replace("const url = `/api/requests/${encodeURIComponent(record.id)}/document`;", "const url = documentUrl(record);")
 .replace("$('download').href = `${url}?download`;", "$('download').href = url; $('download').download = `${record.id}.html`;")
 .replace("$('open-map').href = mapUrl.href;", "$('open-map').hidden = true;")
 .replace("function showProvider() {", "function showProvider() { $('provider-label').textContent = 'DEMO · без AI'; return;")
 .replace("function settings() {", "function settings() { notify('OpenRouter доступен в локальном MVP, не в статическом демо.'); return;")
 .replace("`Источник: OpenRouter · ${parsed.model}. Проверьте заполненные поля.`", "'Источник: заранее подготовленный синтетический пример. Проверьте поля.'")
 .replace("'Разбираем заявку…'", "'Загружаем фиксированный пример…'")
 .replace("'Подтвердите отправку текста в OpenRouter.'", "'Подтвердите демонстрационный режим.'")
 .replace("'Строим маршрут по дорогам…'", "'Рассчитываем по учебному расстоянию…'")
 .replace("'Заявки в реестре'", "'Учебные заявки'");
await writeFile(new URL('app.js',out),app);
await writeFile(new URL('config.js',out),`export const cities=${JSON.stringify(cityCatalog.filter(city=>['Новосибирск','Омск'].includes(city.label)))};\nexport const tariff=${JSON.stringify(tariff)};\n`);
await copyFile(new URL('demo-api.js',import.meta.url), new URL('demo-api.js',out));
await writeFile(new URL('styles.css',out),(await readFile(new URL('styles.css',out),'utf8'))+'\n.demo-banner{padding:12px 16px;border:1px solid #999;border-radius:12px;font-size:13px;margin:0 0 16px}.demo-banner strong{display:block;}\n');
