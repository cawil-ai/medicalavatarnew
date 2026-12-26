import webpush from 'web-push';

const recent = new Map();
const allowed = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com']);

export function validEndpoint(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
      u.pathname.length > 10 && (allowed.has(u.hostname) ||
        /^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname));
  } catch {
    return false;
  }
}

// No subscription database or user-supplied notification text. The browser sends
// its subscription only at the time of an activity reminder.
export async function activityPush(req, res) {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey,
    VITE_APPWRITE_ENDPOINT: endpoint, VITE_APPWRITE_PROJECT_ID: project } = process.env;
  function finish(status, data = {}) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }
  if (!privateKey || !publicKey) return finish(503);
  if (req.method === 'GET') return finish(200, { publicKey });
  if (req.method !== 'POST') return finish(405);
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ') || req.headers['sec-fetch-site'] === 'cross-site') return finish(401);
  if (req.headers['content-type'] !== 'application/json') return finish(415);
  try {
    let raw = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 4096) return finish(413);
    }
    const sub = JSON.parse(raw);
    if (typeof sub?.endpoint !== 'string' || !validEndpoint(sub.endpoint) ||
        typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string') return finish(400);

    const account = await fetch(endpoint.replace(/\/$/, '') + '/account', {
      headers: { 'X-Appwrite-Project': project, 'X-Appwrite-JWT': auth.slice(7) },
      redirect: 'error', signal: AbortSignal.timeout(4000),
    });
    if (!account.ok) return finish(401);
    const { $id } = await account.json();
    if (!$id) return finish(401);
    const now = Date.now();
    for (const [id, until] of recent) if (until <= now) recent.delete(id);
    if (recent.has($id)) return finish(429);
    recent.set($id, now + 60_000);
    await webpush.sendNotification(sub, 'activity', {
      TTL: 90, timeout: 5000, topic: 'aiva-activity',
      vapidDetails: { subject: 'https://medical-avatar-production-1188.up.railway.app', publicKey, privateKey },
    });
    return finish(200, { accepted: true });
  } catch (err) {
    return finish(err instanceof SyntaxError ? 400 : err.statusCode === 410 ? 410 : 502);
  }
}
