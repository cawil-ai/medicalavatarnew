import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { activeReading, readyForReminder, title, message } from '../src/services/activityReminder.mjs';
import { validEndpoint } from '../server/activityPush.mjs';

test('only activity readings trigger the exercise reminder', () => {
  for (const mode of ['Walking','Running','Exercise','Cycling','Swimming','Gym','Yoga','HIIT'])
    assert.equal(activeReading(mode), true);
  for (const mode of ['Resting','Other',undefined]) assert.equal(activeReading(mode), false);
});

test('suppress repeats within 15 minutes', () => {
  assert.ok(readyForReminder(0, 100));
  assert.equal(readyForReminder(100, 900099), false);
  assert.ok(readyForReminder(100, 900100));
});

test('only accept HTTPS push services', () => {
  assert.ok(validEndpoint('https://web.push.apple.com/ExampleSubscription'));
  assert.ok(validEndpoint('https://fcm.googleapis.com/fcm/send/ExampleSubscription'));
  assert.equal(validEndpoint('https://example.org/ExampleSubscription'), false);
  assert.equal(validEndpoint('http://web.push.apple.com/ExampleSubscription'), false);
});

test('push shows fixed activity guidance and opens the Heart page', async () => {
  const events = {};
  let shown, opened;
  const self = {
    addEventListener(name, callback) { events[name] = callback; },
    registration: { showNotification(t, options) { shown = [t, options.body]; } },
    clients: { matchAll: async () => [], openWindow(url) { opened = url; } },
  };
  vm.runInNewContext(readFileSync(new URL('../public/activity-worker.js', import.meta.url), 'utf8'), { self });
  let job;
  const event = { waitUntil(p) { job = p; }, notification: { close() {} } };
  events.push(event);
  await job;
  assert.deepEqual(shown, [title, message]);
  events.notificationclick(event);
  await job;
  assert.equal(opened, '/heart');
});
