import { findCities } from './cities.js';

export const tariff = { base: 3500, km: 42, tonne: 480, cube: 90, minimum: 6500, maxKg: 5000, maxM3: 24 };
export const fields = ['from', 'to', 'cargo', 'kg', 'm3', 'date'];

export function configureTariff(env) {
  const keys = { base: 'TARIFF_BASE', km: 'TARIFF_PER_KM', tonne: 'TARIFF_PER_TONNE', cube: 'TARIFF_PER_M3', minimum: 'TARIFF_MINIMUM' };
  const configured = { ...tariff };
  for (const [field, variable] of Object.entries(keys)) {
    if (!env[variable]?.trim()) continue;
    const value = Number(env[variable]);
    if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000) {
      throw new Error(`${variable} должен быть целым числом от 0 до 1 000 000 ₽.`);
    }
    configured[field] = value;
  }
  return configured;
}

const number = value => {
  const clean = typeof value === 'string' ? value.trim().replace(',', '.') : value;
  return typeof clean === 'number' || (typeof clean === 'string' && /^\d+(?:\.\d+)?$/.test(clean))
    ? Number(clean) : NaN;
};

export function localDate() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date());
}

export function normalizeCargo(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.replace(/\s+/g, ' ').trim().replace(/\.+$/, '');
  const formal = trimmed.replace(/(?<![\p{L}\p{N}])резинов(?:ые|ых)\s+член(?:ы|ов)(?![\p{L}\p{N}])/giu, 'резиновые фаллоимитаторы');
  return formal.replace(/^\p{L}/u, letter => letter.toLocaleUpperCase('ru'));
}

export function validate(input = {}, today = localDate()) {
  const data = Object.fromEntries(fields.map(key => [
    key, typeof input[key] === 'string' ? input[key].trim() : input[key]
  ]));
  const errors = {};
  const places = {};
  for (const key of ['from', 'to']) {
    const candidates = findCities(data[key]);
    if (candidates.length === 1) {
      places[key] = candidates[0];
      data[key] = places[key].label;
    } else {
      errors[key] = candidates.length > 1 ? 'Уточните регион города.' : 'Укажите город из справочника.';
    }
  }
  if (places.from && places.from === places.to) errors.to = 'Город назначения должен отличаться от города отправления.';
  data.cargo = normalizeCargo(data.cargo);
  if (!data.cargo || data.cargo.length > 120) {
    errors.cargo = 'Укажите наименование груза длиной до 120 символов.';
  }
  for (const [key, max, unit] of [['kg', tariff.maxKg, 'кг'], ['m3', tariff.maxM3, 'м³']]) {
    data[key] = number(data[key]);
    if (!Number.isFinite(data[key]) || data[key] <= 0 || data[key] > max) {
      errors[key] = `Укажите значение больше 0 и не выше ${max.toLocaleString('ru-RU')} ${unit}.`;
    }
  }
  const date = typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date) ? new Date(data.date) : null;
  if (!date || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== data.date || data.date < today) {
    errors.date = 'Выберите существующую дату, начиная с сегодняшнего дня.';
  }
  return Object.keys(errors).length ? { errors } : { data, places };
}

const format = value => value.toLocaleString('ru-RU', { maximumFractionDigits: 8 });

export function quote(data, route, rates = tariff) {
  const lines = [
    { label: 'Подача машины', amount: rates.base },
    { label: `${format(route.km)} км × ${rates.km} ₽`, amount: Math.round(route.km * rates.km) },
    { label: `${format(data.kg / 1000)} т × ${rates.tonne} ₽`, amount: Math.round(data.kg / 1000 * rates.tonne) },
    { label: `${format(data.m3)} м³ × ${rates.cube} ₽`, amount: Math.round(data.m3 * rates.cube) }
  ];
  const subtotal = lines.reduce((total, line) => total + line.amount, 0);
  if (subtotal < rates.minimum) lines.push({ label: 'Доплата до минимального тарифа', amount: rates.minimum - subtotal });
  return { data, route, lines, total: Math.max(rates.minimum, subtotal) };
}
