import { setTimeout as delay } from 'node:timers/promises';

export const publicRouter = 'https://routing.openstreetmap.de/routed-car';
const refreshMs = 24 * 60 * 60 * 1000;

export class RouteError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function validPoint(point) {
  return Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)
    && Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90;
}

function simplifiedShape(points) {
  const step = Math.max(1, Math.ceil(points.length / 500));
  return points.filter((_, index) => index % step === 0 || index === points.length - 1);
}

export function createRouter({ baseUrl = publicRouter, fetcher = fetch, spacing = 1050 } = {}) {
  const base = new URL(baseUrl);
  const cache = new Map();
  const pending = new Map();
  let queue = Promise.resolve();
  let lastStart = 0;

  async function fetchRoute(from, to) {
    const points = [[from.lon, from.lat], [to.lon, to.lat]];
    const suffix = points.map(point => point.join(',')).join(';');
    const url = new URL(`${base.pathname.replace(/\/$/, '')}/route/v1/driving/${suffix}`, base.origin);
    url.search = new URLSearchParams({
      overview: 'simplified', geometries: 'geojson', steps: 'false',
      radiuses: '5000;5000', generate_hints: 'false'
    });
    let payload, response;
    try {
      response = await fetcher(url, {
        headers: { 'User-Agent': 'OSK-AI-Logistics/0.2 (local portfolio route planner)' },
        signal: AbortSignal.timeout(12000)
      });
      payload = await response.json();
    } catch {
      throw new RouteError('Сервис маршрутов недоступен. Повторите расчёт позже.', 502);
    }

    if (['NoRoute', 'NoSegment'].includes(payload?.code)) {
      throw new RouteError('Автомобильный маршрут между выбранными городами не найден.', 422);
    }
    const route = payload?.routes?.[0];
    const geometry = route?.geometry?.coordinates;
    if (!response.ok || payload?.code !== 'Ok' || !Number.isFinite(route?.distance)
      || route.distance <= 0 || !Number.isFinite(route.duration) || route.duration <= 0
      || route.geometry?.type !== 'LineString' || !Array.isArray(geometry) || geometry.length < 2 || !geometry.every(validPoint)) {
      throw new RouteError('Сервис карт не вернул дорожный маршрут. Повторите расчёт позже.', 502);
    }

    return {
      km: Math.round(route.distance / 100) / 10,
      minutes: Math.max(1, Math.round(route.duration / 60)),
      stops: [from.label, to.label],
      points,
      shape: simplifiedShape(geometry),
      source: 'osrm'
    };
  }

  return async function routeBetween(from, to) {
    const key = JSON.stringify([from.lon, from.lat, to.lon, to.lat]);
    const entry = cache.get(key);
    if (entry?.expires > Date.now()) return entry.route;
    if (pending.has(key)) return pending.get(key);
    if (pending.size >= 6) throw new RouteError('Сервис маршрутов занят. Повторите расчёт через несколько секунд.', 503);

    const job = queue.then(async () => {
      await delay(Math.max(0, lastStart + spacing - Date.now()));
      lastStart = Date.now();
      const route = await fetchRoute(from, to);
      cache.delete(key);
      cache.set(key, { route, expires: Date.now() + refreshMs });
      if (cache.size > 256) cache.delete(cache.keys().next().value);
      return route;
    });
    queue = job.catch(() => {});
    pending.set(key, job);
    try {
      return await job;
    } finally {
      pending.delete(key);
    }
  };
}
