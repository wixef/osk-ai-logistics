import { cities, tariff } from './config.js';
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date());
const offset=days=>{const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)};
const scenarios=[
 {label:'Упаковка · Новосибирск → Омск',scenarioLabel:'Полная заявка',sourceText:'привет! выгрузка в омске, забирать из новосиба. картонные каробки, веса 468кг, объём 6,4 куба. отправим через три дня',from:'Новосибирск',to:'Омск',cargo:'Картонные коробки',kg:468,m3:6.4,days:3},
 {label:'Книги · назначение не согласовано',scenarioLabel:'Нет назначения',sourceText:'Нужно забрать из Москвы книги, 450 кг, 4 куба, отправление через два дня. Пункт назначения ещё уточняется.',from:'Москва',to:'',cargo:'Книги',kg:450,m3:4,days:2},
 {label:'Плитка · превышен лимит массы',scenarioLabel:'Перегруз',sourceText:'Из Москвы в Тверь плитка на палетах, 5800 кг и 12 м³, отправка через пять дней.',from:'Москва',to:'Тверь',cargo:'Плитка на палетах',kg:5800,m3:12,days:5}
];
const fixtures=[
 {from:'Новосибирск',to:'Омск',km:642.4,minutes:557,points:[[82.9211,55.0282],[73.3675,54.9849]],shape:[[82.9211,55.0282],[81.1,55.15],[80.4,55.32],[79.7,55.05],[77.55,55.25],[75.2,55.08],[73.3675,54.9849]]},
 {from:'Москва',to:'Тверь',km:176,minutes:168,points:[[37.6176,55.7558],[35.9119,56.8587]],shape:[[37.6176,55.7558],[37.1,55.93],[36.73,56.1],[36.28,56.38],[35.9119,56.8587]]}
];
let records=[]; const drafts=new Map();
function fail(message, fields, status=400) { const e=new Error(message); e.fields=fields; e.status=status; throw e; }
export async function api(url,input) {
 if(url==='/api/config')return {cities,tariff,today,aiConfigured:false,model:'fixture/example:free'};
 if(url==='/samples.json')return scenarios;
 if(url==='/api/requests'&&input===undefined)return structuredClone(records);
 if(url==='/api/extract') {const sample=typeof input?.text==='string'?scenarios.find(item=>item.sourceText===input.text.trim()):null;if(input?.consent!==true||!sample)fail('Выберите подготовленный «Пример текста».');const {from,to,cargo,kg,m3,days}=sample;const unresolved={};if(!to)unresolved.to='Назначение не указано. Для примера выберите Тверь.';if(kg>tariff.maxKg)unresolved.kg='Масса превышает 5 000 кг. Уточните вес или пересогласуйте заявленные условия.';return {data:{from,to:to||null,cargo,kg,m3,date:offset(days)},unresolved,model:'fixture',source:'fixture'};}
 if(url==='/api/ai/check')fail('Живой OpenRouter доступен только в локальном MVP.');
 if(url==='/api/quote') {
  if(!input||typeof input!=='object'||Array.isArray(input))fail('Ожидается JSON-объект.');
  const number=value=>{const clean=typeof value==='string'?value.trim().replace(',','.'):value;return typeof clean==='number'||(typeof clean==='string'&&/^\d+(?:\.\d+)?$/.test(clean))?Number(clean):NaN;};
  const data=Object.fromEntries(['from','to','cargo','kg','m3','date'].map(name=>[name,typeof input[name]==='string'?input[name].trim():input[name]]));data.kg=number(data.kg);data.m3=number(data.m3);const errors={};
  if(!fixtures.some(route=>route.from===data.from))errors.from='В сценарии выберите Новосибирск или Москву.';
  const fixture=fixtures.find(route=>route.from===data.from&&route.to===data.to);if(!fixture)errors.to='Выберите Омск для Новосибирска или Тверь для Москвы.';
  if(typeof data.cargo!=='string'||!data.cargo.trim()||data.cargo.length>120)errors.cargo='Укажите название груза до 120 символов.';
  if(!(data.kg>0&&data.kg<=tariff.maxKg))errors.kg='Масса от 0 до 5 000 кг.';
  if(!(data.m3>0&&data.m3<=tariff.maxM3))errors.m3='Объём от 0 до 24 м³.';
  const d=new Date(data.date);if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==data.date||data.date<today)errors.date='Укажите корректную дату не раньше текущей.';
  if(Object.keys(errors).length)fail('Проверьте поля заявки.',errors,422);
  const route={...fixture,source:'fixture',stops:[fixture.from,fixture.to]};
  const lines=[{label:'Подача машины',amount:tariff.base},{label:`${route.km} км × ${tariff.km} ₽`,amount:Math.round(route.km*tariff.km)},{label:`${data.kg/1000} т × ${tariff.tonne} ₽`,amount:Math.round(data.kg/1000*tariff.tonne)},{label:`${data.m3} м³ × ${tariff.cube} ₽`,amount:Math.round(data.m3*tariff.cube)}];
  const subtotal=lines.reduce((sum,l)=>sum+l.amount,0);if(subtotal<tariff.minimum)lines.push({label:'Доплата до минимума',amount:tariff.minimum-subtotal});
  const result={data,route,lines,total:Math.max(subtotal,tariff.minimum),quoteId:`example-${Date.now()}-${Math.random()}`,quotedAt:new Date().toISOString()}; drafts.set(result.quoteId,structuredClone(result)); return result;
 }
 if(url==='/api/requests') {if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.quoteId!=='string')fail('Сначала рассчитайте заявку.');const existing=records.find(r=>r.quoteId===input.quoteId);if(existing)return structuredClone(existing);const draft=drafts.get(input.quoteId);if(!draft)fail('Сначала рассчитайте заявку.');const now=new Date().toISOString();const record={...draft,id:`LG-EX-${records.length+1}`,history:[{status:'Рассчитана',at:draft.quotedAt},{status:'Подтверждена',at:now},{status:'КП сохранено',at:now}]};records=[record,...records];drafts.delete(input.quoteId);return structuredClone(record);}
 fail('Недоступно в этом сценарии.');
}
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export function documentUrl(record) {const {data,lines,total}=record;const doc=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;padding:20px;max-width:680px;margin:auto}td{padding:8px}table{width:100%;border-collapse:collapse}h1,h2,p,td{overflow-wrap:anywhere}td:last-child{white-space:nowrap;text-align:right}@media(max-width:420px){body{padding:12px}h1{font-size:22px}h2{font-size:18px}td{padding:7px 3px}}</style><h1>OSK AI Logistics · Коммерческое предложение</h1><p>Пример КП · тестовые данные. Маршрут и тариф условные.</p><h2>${esc(data.from)} → ${esc(data.to)}</h2><p>${esc(data.cargo)} · ${data.kg} кг · ${data.m3} м³ · ${esc(data.date)}</p><table>${lines.map(l=>`<tr><td>${esc(l.label)}</td><td>${l.amount} ₽</td></tr>`).join('')}</table><h2>Итого: ${total} ₽</h2>`;return URL.createObjectURL(new Blob([doc],{type:'text/html'}));}
