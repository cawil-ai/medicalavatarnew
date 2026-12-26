const minute = 60_000;

// Per-process limits and in-flight deduplication protect shared provider quotas.
// Cache only coarse weather cells, never food searches or precise coordinates.
export function createProviders({ env = process.env, request = fetch, now = Date.now } = {}) {
  const weather = new Map();
  const pending = new Map();
  const budgets = {
    weather: { calls: [], max: 50, window: minute },
    foods: { calls: [], max: 900, window: 60 * minute },
  };

  async function lookup(kind, url) {
    const budget = budgets[kind];
    const time = now();
    budget.calls = budget.calls.filter(t => time - t < budget.window);
    if (budget.calls.length >= budget.max) return [429, {}];
    budget.calls.push(time);
    const response = await request(url, { signal: AbortSignal.timeout(4500), redirect: 'error' });
    if (!response.ok) return [response.status === 429 ? 429 : 502, {}];
    const data = await response.json();
    if (kind === 'foods') {
      if (!Array.isArray(data?.foods)) return [502, {}];
      return [200, { foods: data.foods.map(({ fdcId, description, foodNutrients, foodPortions }) =>
        ({ fdcId, description, foodNutrients, foodPortions })) }];
    }
    const { feels_like: temperature, humidity } = data?.main ?? {};
    if (!Number.isFinite(temperature) || !Number.isFinite(humidity) || humidity < 0 || humidity > 100)
      return [502, {}];
    return [200, { temperature, humidity }];
  }

  return async function resolve(kind, input) {
    try {
      if (kind === 'foods') {
        const query = typeof input?.query === 'string' ? input.query.trim() : '';
        if (!query || query.length > 120) return [400, {}];
        if (!env.USDA_API_KEY) return [503, {}];
        const url = new URL('https://api.nal.usda.gov/fdc/v1/foods/search');
        url.search = new URLSearchParams({ query, api_key: env.USDA_API_KEY, pageSize: '10' });
        return await lookup(kind, url);
      }
      const { lat, lon } = input ?? {};
      if (kind !== 'weather' || !Number.isFinite(lat) || Math.abs(lat) > 90 ||
          !Number.isFinite(lon) || Math.abs(lon) > 180) return [400, {}];
      const coords = { lat: lat.toFixed(1), lon: lon.toFixed(1) };
      const cell = coords.lat + ',' + coords.lon;
      for (const [key, entry] of weather) if (entry.until <= now()) weather.delete(key);
      if (weather.has(cell)) return weather.get(cell).result;
      if (pending.has(cell)) return await pending.get(cell);
      if (!env.OPENWEATHER_API_KEY) return [503, {}];
      const url = new URL('https://api.openweathermap.org/data/2.5/weather');
      url.search = new URLSearchParams({ ...coords, appid: env.OPENWEATHER_API_KEY, units: 'metric' });
      const job = lookup(kind, url).then(result => {
        if (result[0] === 200) weather.set(cell, { result, until: now() + 30 * minute });
        return result;
      }).finally(() => pending.delete(cell));
      pending.set(cell, job);
      return await job;
    } catch {
      // Provider errors may contain a full URL with credentials.
      return [502, {}];
    }
  };
}

const resolve = createProviders();
export async function serveProvider(req, res) {
  function send(status, body = {}) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  if (req.method !== 'POST') return send(405);
  if (req.headers['sec-fetch-site'] === 'cross-site') return send(403);
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') return send(415);
  try {
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 1024) return send(413);
    }
    return send(...await resolve(req.url.slice(5), JSON.parse(body)));
  } catch {
    return send(400);
  }
}
