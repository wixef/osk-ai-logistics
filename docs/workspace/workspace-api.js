import { cities, tariff } from './config.js';
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date());
const future = new Date(`${today}T00:00:00Z`); future.setUTCDate(future.getUTCDate()+3);
const sample = { from:'Новосибирск', to:'Омск', cargo:'Картонные коробки', kg:468, m3:6.4, date:future.toISOString().slice(0,10) };
const text='привет! выгрузка в омске, забирать из новосиба. картонные каробки, веса 468кг, объём 6,4 куба. отправим через три дня';
const route={ km:642.4, minutes:557, source:'fixture', stops:[sample.from,sample.to], points:[[82.9211,55.0282],[73.3675,54.9849]], shape:[[82.9211,55.0282],[79.7,55.05],[73.3675,54.9849]] };
let records=[]; const drafts=new Map();
function fail(message, fields, status=400) { const e=new Error(message); e.fields=fields; e.status=status; throw e; }
const samples=[{...sample,label:'Упаковка · Новосибирск → Омск',days:3},{...sample,to:'',label:'Нет пункта назначения',days:3},{...sample,kg:5800,label:'Превышение массы',days:3}];
export async function api(url,input) {
 if(url==='/api/config')return {cities,tariff,today,aiConfigured:false,model:'fixture/example:free'};
 if(url==='/samples.json')return samples;
 if(url==='/api/requests'&&!input)return records;
 if(url==='/api/extract') { if(input?.consent!==true||input.text.trim()!==text)fail('Выберите подготовленный «Пример текста».'); return {data:sample,unresolved:{},model:'fixture',source:'fixture'}; }
 if(url==='/api/ai/check')fail('Живой OpenRouter доступен только в локальном MVP.');
 if(url==='/api/quote') {
  const data={...input,kg:Number(String(input.kg).replace(',','.')),m3:Number(String(input.m3).replace(',','.'))}; const errors={};
  if(data.from!==sample.from)errors.from='В этом примере выберите Новосибирск.';
  if(data.to!==sample.to)errors.to='В этом примере выберите Омск.';
  if(!data.cargo.trim()||data.cargo.length>120)errors.cargo='Укажите название груза до 120 символов.';
  if(!(data.kg>0&&data.kg<=tariff.maxKg))errors.kg='Масса от 0 до 5 000 кг.';
  if(!(data.m3>0&&data.m3<=tariff.maxM3))errors.m3='Объём от 0 до 24 м³.';
  const d=new Date(data.date);if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==data.date||data.date<today)errors.date='Укажите корректную дату не раньше текущей.';
  if(Object.keys(errors).length)fail('Проверьте поля заявки.',errors,422);
  const lines=[{label:'Подача машины',amount:tariff.base},{label:`${route.km} км × ${tariff.km} ₽`,amount:Math.round(route.km*tariff.km)},{label:`${data.kg/1000} т × ${tariff.tonne} ₽`,amount:Math.round(data.kg/1000*tariff.tonne)},{label:`${data.m3} м³ × ${tariff.cube} ₽`,amount:Math.round(data.m3*tariff.cube)}];
  const subtotal=lines.reduce((sum,l)=>sum+l.amount,0);if(subtotal<tariff.minimum)lines.push({label:'Доплата до минимума',amount:tariff.minimum-subtotal});
  const result={data,route,lines,total:Math.max(subtotal,tariff.minimum),quoteId:`example-${Date.now()}-${Math.random()}`,quotedAt:new Date().toISOString()}; drafts.set(result.quoteId,result); return result;
 }
 if(url==='/api/requests') {const existing=records.find(r=>r.quoteId===input.quoteId);if(existing)return existing;const draft=drafts.get(input.quoteId);if(!draft)fail('Сначала рассчитайте заявку.');const now=new Date().toISOString();const record={...draft,id:`LG-EX-${records.length+1}`,history:[{status:'Рассчитана',at:draft.quotedAt},{status:'Подтверждена',at:now},{status:'КП сохранено',at:now}]};records=[record,...records];return record;}
 fail('Недоступно в этом сценарии.');
}
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export function documentUrl(record) {const {data,lines,total}=record;const doc=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;padding:20px;max-width:680px;margin:auto}td{padding:8px}table{width:100%;border-collapse:collapse}h1,h2,p,td{overflow-wrap:anywhere}td:last-child{white-space:nowrap;text-align:right}@media(max-width:420px){body{padding:12px}h1{font-size:22px}h2{font-size:18px}td{padding:7px 3px}}</style><h1>OSK AI Logistics · Коммерческое предложение</h1><p>Пример КП · тестовые данные. Маршрут и тариф условные.</p><h2>${esc(data.from)} → ${esc(data.to)}</h2><p>${esc(data.cargo)} · ${data.kg} кг · ${data.m3} м³ · ${esc(data.date)}</p><table>${lines.map(l=>`<tr><td>${esc(l.label)}</td><td>${l.amount} ₽</td></tr>`).join('')}</table><h2>Итого: ${total} ₽</h2>`;return URL.createObjectURL(new Blob([doc],{type:'text/html'}));}
