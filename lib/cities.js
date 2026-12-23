import { readFileSync } from 'node:fs';

const rows = JSON.parse(readFileSync(new URL('./catalog/cities.json', import.meta.url), 'utf8'));
const cityCounts = new Map(), regionCounts = new Map();
for (const [name, region] of rows) {
  cityCounts.set(name, (cityCounts.get(name) ?? 0) + 1);
  const key = `${name}, ${region}`;
  regionCounts.set(key, (regionCounts.get(key) ?? 0) + 1);
}

export const cities = rows.map(([name, region, district, lon, lat, population]) => {
  const withRegion = `${name}, ${region}`;
  const detail = regionCounts.get(withRegion) > 1 ? `${region}, ${district}` : region;
  return { name, region, detail, label: cityCounts.get(name) > 1 ? `${name}, ${detail}` : name, lon, lat, population };
}).sort((a, b) => b.population - a.population || a.name.localeCompare(b.name, 'ru'));

export const cityCatalog = cities.map(({ name, detail, label }) => ({
  name, detail: name === detail ? 'Город федерального значения' : detail, label
}));

export function normalizeCity(value) {
  return typeof value === 'string' ? value.normalize('NFKC').toLowerCase().replaceAll('ё', 'е')
    .replace(/^\s*г(?:\.\s*|\s+)(?=\p{L})/u, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : '';
}

const aliases = new Map(Object.entries({
  'мск': ['Москва'], 'москвы': ['Москва'], 'москву': ['Москва'],
  'питер': ['Санкт-Петербург'], 'питера': ['Санкт-Петербург'], 'спб': ['Санкт-Петербург'],
  'санкт петербурга': ['Санкт-Петербург'], 'петербург': ['Санкт-Петербург'],
  'новосиб': ['Новосибирск'], 'новосиба': ['Новосибирск'], 'новосибирска': ['Новосибирск'],
  'омска': ['Омск'], 'екб': ['Екатеринбург'], 'екатеринбурга': ['Екатеринбург'],
  'самары': ['Самара'],
  'нижнего новгорода': ['Нижний Новгород'],
  'ростова на дону': ['Ростов-на-Дону'], 'ростов': ['Ростов Великий', 'Ростов-на-Дону'],
  'ростова': ['Ростов Великий', 'Ростов-на-Дону'], 'ростова великого': ['Ростов Великий']
}));

const index = cities.map(city => ({
  city,
  name: normalizeCity(city.name),
  label: normalizeCity(city.label),
  detail: normalizeCity(city.detail)
}));

const regionWords = new Set(['обл', 'область', 'области', 'республика', 'респ', 'республики', 'край', 'края', 'район', 'района', 'ао', 'автономный', 'округ']);

export function findCities(value) {
  const key = normalizeCity(value);
  if (!key || key.length > 200) return [];
  const exact = index.filter(entry => entry.label === key || entry.name === key);
  if (exact.length) return exact.map(entry => entry.city);
  const alias = aliases.get(key);
  if (alias) return cities.filter(city => alias.includes(city.name));

  const matches = index.filter(entry => {
    if (!key.startsWith(`${entry.name} `)) return false;
    const tokens = key.slice(entry.name.length + 1).split(' ').filter(token => !regionWords.has(token));
    return tokens.length > 0 && tokens.every(token => entry.detail.split(' ').includes(token));
  });
  return matches.map(entry => entry.city);
}
