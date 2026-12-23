const $ = id => document.getElementById(id);
const form = $('request-form');
const names = ['from', 'to', 'cargo', 'kg', 'm3', 'date'];
const labels = { from: 'откуда', to: 'куда', cargo: 'груз', kg: 'масса', m3: 'объём', date: 'дата' };
const rub = value => `${value.toLocaleString('ru-RU')} ₽`;
const km = value => `${value.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} км`;
const dateLabel = value => value.split('-').reverse().join('.');
const timeLabel = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' });

const icons = {
  check: '<path d="m5 12 4 4L19 6"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  tag: '<path d="M20 13l-7 7-10-10V3h7l10 10Z"/><circle cx="7.5" cy="7.5" r="1"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/><circle cx="12" cy="12" r="7"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
  map: '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16"/>',
  spark: '<path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3Zm7 0v4m-2-2h4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  calculator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8m-8 5h1m3 0h1m3 0h.01M8 16h1m3 0h1m3 0h.01"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  pin: '<path d="M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
  flag: '<path d="M6 21V4m0 1c5-4 7 4 13 0v9c-6 4-8-4-13 0"/>',
  route: '<circle cx="6" cy="6" r="2"/><circle cx="18" cy="18" r="2"/><path d="M8 6h8a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h8"/>',
  external: '<path d="M13 5h6v6m0-6-9 9M9 5H5v14h14v-4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>'
};
function icon(name) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
  return span;
}

for (const placeholder of document.querySelectorAll('[data-icon]')) {
  const glyph = icon(placeholder.dataset.icon);
  glyph.className = placeholder.className;
  placeholder.replaceWith(glyph);
}

let config;
let model;
let sampleData;
let result;
let revision = 0;
let aiCheck = { model: '', state: '' };
let toastTimer;

function element(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

async function api(url, data) {
  let response;
  try {
    response = await fetch(url, data === undefined ? undefined : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
  } catch {
    throw new Error('Нет связи с сервером. Повторите попытку.');
  }

  const value = await response.json();
  if (!response.ok) {
    const error = new Error(value.message ?? 'Проверьте поля заявки.');
    error.fields = value.errors;
    error.status = response.status;
    throw error;
  }
  return value;
}

function feedback(id, message = '', isError = false) {
  const target = $(id);
  target.textContent = message;
  target.dataset.error = String(isError);
}

function showErrors(errors = {}) {
  for (const name of names) {
    const error = errors[name];
    $(`error-${name}`).textContent = error || '';
    if (error) $(name).setAttribute('aria-invalid', 'true');
    else $(name).removeAttribute('aria-invalid');
  }
}

function drawRoute(canvas, shape) {
  const context = canvas.getContext('2d');
  if (!context || shape.length < 2) return;
  const { width, height } = canvas;
  context.clearRect(0, 0, width, height);
  const longitudeWeight = Math.cos(shape[0][1] * Math.PI / 180);
  let previous = shape[0][0];
  const projected = shape.map(([lon, lat]) => {
    const unwrapped = previous + ((lon - previous + 540) % 360) - 180;
    previous = unwrapped;
    return [unwrapped * longitudeWeight, -lat];
  });
  const xs = projected.map(point => point[0]);
  const ys = projected.map(point => point[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const rangeX = Math.max(...xs) - minX, rangeY = Math.max(...ys) - minY;
  const scale = Math.min((width - 72) / Math.max(rangeX, .00001), (height - 46) / Math.max(rangeY, .00001));
  const offsetX = (width - rangeX * scale) / 2, offsetY = (height - rangeY * scale) / 2;
  const mirror = projected[0][0] > projected.at(-1)[0];
  const points = projected.map(([x, y]) => { const screenX=(x - minX) * scale + offsetX; return [mirror ? width-screenX : screenX, (y - minY) * scale + offsetY]; });
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.beginPath();
  for (const [index, [x, y]] of points.entries()) {
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.strokeStyle = '#c0c0c035';
  context.lineWidth = 9;
  context.stroke();
  context.strokeStyle = '#cfcfcf';
  context.lineWidth = 2.8;
  context.stroke();
  for (const [index, [x, y]] of [points[0], points.at(-1)].entries()) {
    context.beginPath();
    context.arc(x, y, 5.2, 0, 2 * Math.PI);
    context.fillStyle = index ? '#cfcfcf' : '#151515';
    context.fill();
    context.strokeStyle = '#cfcfcf';
    context.lineWidth = 1.8;
    context.stroke();
  }
}

function durationLabel(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && `${hours} ч`, rest && `${rest} мин`].filter(Boolean).join(' ');
}

function showResult(current) {
  $('result-empty').hidden = Boolean(current);
  $('result-data').hidden = !current;
  $('route-from').textContent = current?.data.from ?? 'Отправление';
  $('route-to').textContent = current?.data.to ?? 'Назначение';
  $('route-distance').textContent = current ? km(current.route.km) : '';
  $('route-map').hidden = !current;
  $('route-placeholder').hidden = Boolean(current);
  feedback('save-feedback');
  $('route-source').textContent = current ? (current.route.source === 'osrm' ? 'Схема маршрута · OpenStreetMap / OSRM' : 'Условная схема · заданные точки') : 'Схема маршрута · ожидает данных';
  refreshWorkflow(current ? 'quote' : undefined);
  if (!current) return;
  drawRoute($('route-map'), current.route.shape);
  $('route-stops').textContent = 'Время в движении, без погрузки и остановок';
  const mapUrl = new URL('https://www.openstreetmap.org/directions');
  mapUrl.searchParams.set('engine', 'fossgis_osrm_car');
  mapUrl.searchParams.set('route', current.route.points.map(([lon, lat]) => `${lat},${lon}`).join(';'));
  $('open-map').href = mapUrl.href;
  $('fact-distance').textContent = km(current.route.km);
  $('fact-duration').textContent = durationLabel(current.route.minutes);
  $('capacity-lines').replaceChildren(capacityRow('Масса', current.data.kg, config.tariff.maxKg, 'кг'), capacityRow('Объём', current.data.m3, config.tariff.maxM3, 'м³'));
  $('cost-lines').replaceChildren(...current.lines.map(line => {
    const row = costRow(line.label, rub(line.amount));
    const bar = element('span', '', 'cost-bar');
    bar.style.setProperty('--ratio', Math.min(100, line.amount / current.total * 100) + '%');
    bar.setAttribute('aria-hidden', 'true'); row.append(bar); return row;
  }));
  $('quote-total').textContent = rub(current.total);
  $('save').disabled = false;
}

function invalidate() {
  revision++;
  result = null;
  showResult(null);
  feedback('form-feedback');
  refreshWorkflow();
}

function notify(message) {
  const toast = $('toast');
  toast.hidden = false;
  toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3500);
}

function refreshWorkflow(stage) {
  const filled = names.filter(name => $(name).value.trim()).length;
  $('field-progress').textContent = filled + ' / 6';
  $('field-status').textContent = filled === 6 ? '6 полей заполнены · требуется сверка оператором' : 'Заполнено ' + filled + ' из 6 · проверьте недостающие данные';
  const current = stage || (filled ? 'review' : 'input');
  for (const step of document.querySelectorAll('.workflow li')) {
    if (step.dataset.step === current) step.setAttribute('aria-current','step'); else step.removeAttribute('aria-current');
  }
}
function capacityRow(label, value, max, unit) {
  const row=element('div','','capacity-row'); const percent=Math.round(value/max*100);
  const caption=element('div','','capacity-label'); caption.append(element('span',label),element('strong',value.toLocaleString('ru-RU')+' / '+max.toLocaleString('ru-RU')+' '+unit+' · '+percent+'%'));
  const bar=element('progress','');bar.max=max;bar.value=value;bar.setAttribute('aria-label',label+' '+percent+'%');row.append(caption,bar);return row;
}
function costRow(label, amount) {
  const row = element('div', '');
  row.append(element('dt', label), element('dd', amount));
  return row;
}

function fill(data) {
  invalidate();
  showErrors();
  writeFields(data);
  refreshWorkflow();
}

function writeFields(data) {
  for (const name of names) {
    const value = data[name] ?? '';
    $(name).value = typeof value === 'number' ? String(value).replace('.', ',') : value;
  }
}

const cityKey = value => value.normalize('NFKC').toLowerCase().replaceAll('ё', 'е')
  .replace(/^\s*г(?:\.\s*|\s+)(?=\p{L})/u, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function setupCityInput(name, cities) {
  const input = $(name);
  const options = $(`cities-${name}`);
  let matches = [];
  let active = -1;

  function close() {
    active = -1;
    options.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function pick(index) {
    input.value = matches[index].label;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    close();
  }

  function render() {
    active = -1;
    input.removeAttribute('aria-activedescendant');
    const key = cityKey(input.value);
    const byName = cities.filter(city => city.key.startsWith(key));
    const other = byName.length < 9 && key
      ? cities.filter(city => !city.key.startsWith(key) && city.search.includes(key)) : [];
    matches = [...byName.filter(city => city.key === key), ...byName.filter(city => city.key !== key), ...other].slice(0, 9);
    options.replaceChildren(...matches.map((city, index) => {
      const option = element('li', '');
      option.id = `${name}-option-${index}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.append(element('strong', city.name), element('small', city.detail));
      option.addEventListener('pointerdown', event => event.preventDefault());
      option.addEventListener('click', () => pick(index));
      return option;
    }));
    if (!matches.length) {
      const empty = element('li', 'Города не найдены', 'no-results');
      empty.setAttribute('role', 'presentation');
      options.append(empty);
    }
    options.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  input.addEventListener('input', render);
  input.addEventListener('focus', render);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !options.hidden) {
      event.preventDefault();
      close();
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      if (options.hidden) render();
      if (!matches.length) return;
      const next = event.key === 'ArrowDown' ? active + 1 : active < 0 ? matches.length - 1 : active - 1;
      active = (next + matches.length) % matches.length;
      for (const [index, option] of Array.from(options.children).entries()) {
        option.setAttribute('aria-selected', String(index === active));
      }
      const selected = options.children[active];
      input.setAttribute('aria-activedescendant', selected.id);
      selected.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && !options.hidden && active >= 0) {
      event.preventDefault();
      pick(active);
    }
  });
}

function addDays(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function renderRecords(records) {
  $('metric-count').textContent = records.length;
  $('metric-docs').textContent = records.filter(record => record.history.some(event => event.status === 'КП сохранено')).length;
  $('registry-count').textContent = records.length;
  $('registry-empty').hidden = records.length > 0;
  $('registry-empty').textContent = 'Здесь появится первая сохранённая заявка.';
  $('records').replaceChildren(...records.map(record => {
    const row = element('tr', '');
    const id = element('td', '');
    id.append(element('strong', record.id));
    const status = element('td', '');
    status.append(element('span', record.history.at(-1).status, 'status-tag'));
    const action = element('td', '');
    const button = element('button', 'Открыть', 'button button-outline table-action');
    button.setAttribute('aria-label', `Открыть заявку ${record.id}`);
    button.addEventListener('click', () => showDocument(record));
    action.append(button);
    const cells = [id, element('td', `${record.data.from} → ${record.data.to}`), element('td', dateLabel(record.data.date)), element('td', rub(record.total)), status, action];
    const headings = ['Заявка', 'Маршрут', 'Отправление', 'Стоимость', 'Статус', ''];
    cells.forEach((cell, index) => { cell.dataset.label = headings[index]; });
    row.append(...cells);
    return row;
  }));
}

async function loadRecords() {
  try {
    renderRecords(await api('/api/requests'));
  } catch (error) {
    $('registry-empty').hidden = false;
    $('registry-empty').textContent = error.message;
  }
}

function showDocument(record) {
  $('document-id').textContent = `${record.id} · ${record.data.from} → ${record.data.to}`;
  const url = `/api/requests/${encodeURIComponent(record.id)}/document`;
  $('preview').src = url;
  $('open-document').href = url;
  $('download').href = `${url}?download`;
  $('history').replaceChildren(...record.history.map(event => {
    const item = element('li', '');
    const time = element('time', `${timeLabel.format(new Date(event.at))} МСК`);
    time.dateTime = event.at;
    item.append(element('strong', event.status), time);
    return item;
  }));
  $('document-dialog').showModal();
}

function showProvider() {
  const state = model === aiCheck.model ? aiCheck.state : '';
  $('provider-open').dataset.state = state || (config?.aiConfigured ? 'configured' : '');
  $('provider-label').textContent = {
    connected: 'OpenRouter подключён',
    error: 'Ошибка OpenRouter',
    configured: 'OpenRouter настроен'
  }[$('provider-open').dataset.state] ?? 'OpenRouter';
}

function settings() {
  if (!config) return;
  $('model').value = model;
  $('settings-note').textContent = config.aiConfigured
    ? 'Ключ задан на сервере. Проверка отправит синтетическую заявку выбранной модели.'
    : 'Задайте OPENROUTER_API_KEY в локальном файле .env и перезапустите сервер.';
  feedback('settings-feedback');
  $('settings-dialog').showModal();
}

function validModel() {
  const value = $('model').value.trim();
  if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+:free$/.test(value)) {
    feedback('settings-feedback', 'Укажите бесплатную модель в формате провайдер/модель:free.', true);
    $('model').focus();
    return null;
  }
  return value;
}

form.addEventListener('input', event => {
  invalidate();
  const field = event.target;
  field.removeAttribute('aria-invalid');
  const message = $(`error-${field.name}`);
  if (message) message.textContent = '';
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!config) return;
  const snapshot = revision;
  const button = $('calculate');
  button.disabled = true;
  result = null;
  showResult(null);
  showErrors();
  feedback('form-feedback', 'Строим маршрут по дорогам…');
  try {
    const calculated = await api('/api/quote', Object.fromEntries(new FormData(form)));
    if (revision !== snapshot) return;
    result = calculated;
    writeFields(result.data);
    showResult(result);
    feedback('form-feedback');
  } catch (error) {
    if (revision !== snapshot) return;
    result = null;
    showResult(null);
    showErrors(error.fields);
    feedback('form-feedback', error.message, true);
    if (error.fields) $(Object.keys(error.fields)[0])?.focus();
  } finally {
    button.disabled = false;
  }
});

$('save').addEventListener('click', async () => {
  const current = result;
  if (!current) return;
  const button = $('save');
  button.disabled = true;
  feedback('save-feedback');
  try {
    const record = await api('/api/requests', { quoteId: current.quoteId });
    if (result === current) {
      invalidate();
      refreshWorkflow('quote');
      showDocument(record);
    }
    await loadRecords();
    notify(`${record.id} · КП сохранено`);
  } catch (error) {
    if (result !== current) return;
    if (error.fields || error.status === 409) {
      invalidate();
      showErrors(error.fields);
      feedback('form-feedback', error.message, true);
    } else {
      feedback('save-feedback', error.message, true);
      button.disabled = false;
    }
  }
});

$('new-request').addEventListener('click', () => {
  fill({});
  chooseSource('');
  feedback('ai-feedback');
  $('source').focus({ preventScroll: true });
});

$('extract').addEventListener('click', async () => {
  const text = $('source').value.trim();
  const button = $('extract');
  const snapshot = revision;
  const requestedModel = model;
  button.disabled = true;
  feedback('ai-feedback', 'Разбираем заявку…');
  try {
    if (!text) throw new Error('Введите текст заявки.');
    if (!$('ai-consent').checked) throw new Error('Подтвердите отправку текста в OpenRouter.');
    const parsed = await api('/api/extract', { text, model: requestedModel, consent: true });
    $('ai-consent').checked = false;
    aiCheck = { model: requestedModel, state: parsed.partial ? 'error' : 'connected' };
    showProvider();
    if (revision !== snapshot || $('source').value.trim() !== text) {
      feedback('ai-feedback', 'Данные изменились во время разбора. Запустите разбор снова, чтобы применить ответ.');
      return;
    }
    fill(parsed.data);
    showErrors(parsed.unresolved);
    const missing = names.filter(name => !$(name).value || parsed.unresolved[name]).map(name => labels[name]);
    const prefix = parsed.partial ? 'AI не завершил разбор. Резервный разбор по правилам, не ответ AI.' : `Источник: OpenRouter · ${parsed.model}. Проверьте заполненные поля.`;
    const message = missing.length ? `${prefix} Требуется уточнить: ${missing.join(', ')}.` : prefix;
    feedback('ai-feedback', message, missing.length > 0);
  } catch (error) {
    feedback('ai-feedback', error.message, true);
  } finally {
    button.disabled = false;
  }
});

const defaultText = 'привет! выгрузка в омске, забирать из новосиба. картонные каробки, веса 468кг, объём 6,4 куба. отправим через три дня';
function chooseSource(text, clearFields = false) {
  if (clearFields) fill({});
  $('ai-consent').checked = false;
  $('source').value = text;
  for (const candidate of $('scenario-choices').children) candidate.setAttribute('aria-pressed',String(candidate.dataset.source===text));
  feedback('ai-feedback');
}
$('text-example').addEventListener('click', () => { chooseSource(defaultText); $('source').focus(); });
$('source').addEventListener('input', () => { $('ai-consent').checked = false; for(const candidate of $('scenario-choices').children)candidate.setAttribute('aria-pressed',String(candidate.dataset.source===$('source').value)); feedback('ai-feedback'); });

$('settings-form').addEventListener('submit', event => {
  event.preventDefault();
  const selected = validModel();
  if (!selected) return;
  model = selected;
  localStorage.setItem('osk-logistics-model', model);
  showProvider();
  $('settings-dialog').close();
  notify(`Модель выбрана: ${model}`);
});

$('check-ai').addEventListener('click', async () => {
  const selected = validModel();
  if (!selected) return;
  const button = $('check-ai');
  feedback('settings-feedback', 'Отправляем контрольную заявку…');
  button.disabled = true;
  try {
    const checked = await api('/api/ai/check', { model: selected });
    aiCheck = { model: selected, state: 'connected' };
    feedback('settings-feedback', `Тестовая заявка разобрана. Модель: ${checked.model}.`);
  } catch (error) {
    aiCheck = { model: selected, state: config.aiConfigured ? 'error' : '' };
    feedback('settings-feedback', error.message, true);
  } finally {
    showProvider();
    button.disabled = false;
  }
});

for (const [button, dialog] of [['tariff-open', 'tariff-dialog'], ['samples-open', 'samples-dialog']]) {
  $(button).addEventListener('click', () => { if (config) $(dialog).showModal(); });
}
$('settings-open').addEventListener('click', settings);
$('provider-open').addEventListener('click', settings);
for (const button of document.querySelectorAll('.close-dialog')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

async function initialize() {
  try {
    [config, sampleData] = await Promise.all([api('/api/config'), api('/samples.json')]);
    const savedModel = localStorage.getItem('osk-logistics-model');
    model = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+:free$/.test(savedModel || '') ? savedModel : config.model;
    const indexedCities = config.cities.map(city => ({ ...city, key: cityKey(city.name), search: cityKey(`${city.name} ${city.detail}`) }));
    for (const name of ['from', 'to']) setupCityInput(name, indexedCities);
    $('date').min = config.today;
    $('metric-cities').textContent = config.cities.length.toLocaleString('ru-RU');
    const { base, km, tonne, cube, minimum, maxKg, maxM3 } = config.tariff;
    $('tariff-lines').replaceChildren(
      costRow('Подача машины', rub(base)),
      costRow('За километр', rub(km)),
      costRow('За тонну', rub(tonne)),
      costRow('За кубометр', rub(cube)),
      costRow('Минимальный тариф', rub(minimum)),
      costRow('Лимит массы', `${maxKg.toLocaleString('ru-RU')} кг`),
      costRow('Лимит объёма', `${maxM3} м³`)
    );
    const sourceScenarios = sampleData.filter(sample => sample.sourceText && sample.scenarioLabel);
    $('scenario-choices').hidden = !sourceScenarios.length;
    $('scenario-choices').replaceChildren(...sourceScenarios.map(sample => {
      const button=element('button',sample.scenarioLabel,'scenario-button');button.type='button';
      button.dataset.source=sample.sourceText;button.addEventListener('click',()=>chooseSource(sample.sourceText,true));
      button.setAttribute('aria-pressed','false');return button;
    }));
    $('samples-list').replaceChildren(...sampleData.map(sample => {
      const button = element('button', sample.label, 'button button-outline');
      button.append(icon('chevron'));
      button.addEventListener('click', () => {
        fill({ ...sample, date: addDays(config.today, sample.days) });
        if (sample.sourceText) chooseSource(sample.sourceText);
        $('samples-dialog').close();
        $('calculate').focus();
      });
      return button;
    }));
    showProvider();
    refreshWorkflow();
    await loadRecords();
  } catch (error) {
    feedback('form-feedback', error.message, true);
    $('registry-empty').textContent = 'Реестр недоступен. Обновите страницу для повторной попытки.';
  }
}
initialize();
