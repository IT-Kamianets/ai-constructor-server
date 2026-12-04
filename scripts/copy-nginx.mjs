// After the production build: puts the nginx snippet next to the web app, so a deploy carries both.
//   dist/app/browser   the web app (the site's root)
//   dist/app/nginx     ai-server.conf, which the site's server block includes
import { cp } from 'node:fs/promises';

await cp(new URL('../ai-server/nginx/', import.meta.url), new URL('../dist/app/nginx/', import.meta.url), { recursive: true });
console.log('Copied ai-server/nginx into dist/app/nginx.');
