import { activityPush } from './server/activityPush.mjs';
import { serveProvider } from './server/providers.mjs';
import { createServer } from 'node:http';
import handler from 'serve-handler';

const port = Number(process.env.PORT || 3000);
// Face API stores binary model weights without file extensions. Keep all
// model requests out of the SPA fallback, including missing shards.
const models = { public: 'dist', directoryListing: false, cleanUrls: false };
const options = {
  public: 'dist',
  directoryListing: false,
  // React Router resolves deep links such as /heart on page refresh.
  rewrites: [{ source: '**', destination: '/index.html' }],
};

createServer((request, response) =>
  request.url === '/api/activity-push' ? activityPush(request, response) :
  request.url === '/api/weather' || request.url === '/api/foods'
    ? serveProvider(request, response)
    : handler(request, response, request.url?.startsWith('/models/') ? models : options))
  .listen(port, '0.0.0.0', () => console.log(`Serving app on port ${port}`));
