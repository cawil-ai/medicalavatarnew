import test from 'node:test';
import assert from 'node:assert/strict';
import { createProviders } from '../server/providers.mjs';

const env = { USDA_API_KEY: 'test-food', OPENWEATHER_API_KEY: 'test-weather' };
const place = { lat: 14.603, lon: 120.98 };
const weather = () => Response.json({ main: { feels_like: 0, humidity: 61 } });

test('coarse cells share concurrent requests and expire at 30 minutes', async () => {
  let clock = 0;
  const urls = [];
  const resolve = createProviders({ env, now: () => clock, request: async url => {
    urls.push(url);
    return weather();
  }});
  const lookup = () => resolve('weather', place);
  const [first] = await Promise.all([lookup(), lookup()]);
  assert.deepEqual(first, [200, { temperature: 0, humidity: 61 }]);
  assert.equal(urls[0].searchParams.get('lat'), '14.6');
  assert.equal(urls[0].searchParams.get('appid'), env.OPENWEATHER_API_KEY);
  clock = 1799999;
  await resolve('weather', { ...place, lat: 14.61 });
  assert.equal(urls.length, 1);
  await resolve('weather', { ...place, lat: 15 });
  assert.equal(urls.length, 2);
  clock++;
  await lookup();
  assert.equal(urls.length, 3);
});

test('provider errors are sanitized and never cached as weather', async () => {
  const replies = [new Response('sensitive', { status: 429 }), Response.json({}), weather()];
  const resolve = createProviders({ env, request: async () => replies.shift() });
  assert.deepEqual(await resolve('weather', place), [429, {}]);
  assert.deepEqual(await resolve('weather', place), [502, {}]);
  assert.equal((await resolve('weather', place))[0], 200);
});

test('missing provider settings and invalid inputs do not require external requests', async () => {
  const resolve = createProviders({ env: {} });
  assert.equal((await resolve('foods', { query: 'rice' }))[0], 503);
  assert.equal((await resolve('weather', place))[0], 503);
  assert.equal((await resolve('weather', { lat: 91, lon: 0 }))[0], 400);
  assert.equal((await resolve('foods', { query: ' ' }))[0], 400);
});

test('food search encodes user text and omits upstream metadata', async () => {
  const query = 'rice & beans';
  const resolve = createProviders({ env, request: async url => {
    assert.equal(url.searchParams.get('api_key'), env.USDA_API_KEY);
    assert.equal(url.searchParams.get('query'), query);
    return Response.json({ foods: [{ description: 'rice', foodNutrients: [] }], metadata: 'hidden' });
  }});
  const [status, data] = await resolve('foods', { query });
  assert.equal(status, 200);
  assert.equal(data.foods[0].description, 'rice');
  assert.equal(data.metadata, undefined);
});
