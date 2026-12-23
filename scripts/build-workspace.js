import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { cityCatalog } from '../lib/cities.js';
import { tariff } from '../lib/logistics.js';
const out = new URL('../docs/workspace/', import.meta.url);
const src = new URL('../public/', import.meta.url);
await mkdir(out, { recursive: true });
for (const name of ['styles.css', 'osk-logistics-mark.svg']) await copyFile(new URL(name,src), new URL(name,out));
const html=(await readFile(new URL('index.html',src),'utf8'))
 .replaceAll('href="/', 'href="./').replaceAll('src="/', 'src="./')
 .replace('<div class="page-heading">','<p class="scenario-banner" role="note"><strong>Интерактивный сценарий.</strong> Пример заявки и расчёт по условным ставкам. Поля и маршрут подготовлены заранее. OpenRouter и OSRM работают в локальной версии. История доступна до перезагрузки.</p><div class="page-heading">')
 .replace('AI-разбор заявки','Пример результата AI-разбора').replace('Вставьте обезличенный текст заявки.','Выберите исходное сообщение. Результат подготовлен заранее, автоматический разбор не запускается.')
 .replace('Разрешаю отправить этот обезличенный текст в OpenRouter.','Подтверждаю использование подготовленного примера, без вызова модели.').replace('Заполнить поля','Извлечь поля примера')
 .replace('Автомаршрут','Условный маршрут').replace('Города в справочнике','Доступные города').replace('На карте ','')
 .replace('Расчётная стоимость (пример ставок)','Расчётная стоимость').replace('Расчёт по дорожному маршруту между центрами городов.','Расстояние в этом примере фиксировано.');
await writeFile(new URL('index.html',out),html);
await writeFile(new URL('../index.html',out),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0; url=./workspace/"><title>OSK AI Logistics · Рабочее пространство</title><a href="./workspace/">Открыть рабочее пространство OSK AI Logistics</a>');
const app=(await readFile(new URL('app.js',src),'utf8'))
 .replace(/async function api\(url, data\) \{[\s\S]*?\n\}\n\nfunction feedback/, 'function feedback')
 .replace("const $ =", "import { api, documentUrl } from './workspace-api.js';\nconst $ =")
 .replace("const url = `/api/requests/${encodeURIComponent(record.id)}/document`;", "const url = documentUrl(record);")
 .replace("$('download').href = `${url}?download`;", "$('download').href = url; $('download').download = `${record.id}.html`;")
 .replace("$('open-map').href = mapUrl.href;", "$('open-map').hidden = true;")
 .replace("function showProvider() {", "function showProvider() { $('provider-label').textContent = 'Тестовые данные'; return;")
 .replace("function settings() {", "function settings() { notify('Подключение OpenRouter доступно в локальной версии.'); return;")
 .replace("`Источник: OpenRouter · ${parsed.model}. Проверьте заполненные поля.`", "'Источник: подготовленные поля. Проверьте данные.'")
 .replace("'Разбираем заявку…'", "'Загружаем фиксированный пример…'")
 .replace("'Подтвердите отправку текста в OpenRouter.'", "'Подтвердите использование подготовленного примера.'")
 .replace("'Строим маршрут по дорогам…'", "'Рассчитываем по условному расстоянию…'")
 .replace("'Заявки в реестре'", "'Примеры заявок'");
await writeFile(new URL('app.js',out),app);
await writeFile(new URL('config.js',out),`export const cities=${JSON.stringify(cityCatalog.filter(city=>['Новосибирск','Омск','Москва','Тверь'].includes(city.label)))};\nexport const tariff=${JSON.stringify(tariff)};\n`);
await copyFile(new URL('workspace-api.js',import.meta.url), new URL('workspace-api.js',out));
await writeFile(new URL('styles.css',out),(await readFile(new URL('styles.css',out),'utf8'))+'\n.scenario-banner{padding:10px 12px;border:1px solid var(--line);background:#171718;border-radius:9px;color:var(--muted);font-size:12px;margin:0 0 16px}.scenario-banner strong{color:var(--ink);font-weight:650;}\n');
