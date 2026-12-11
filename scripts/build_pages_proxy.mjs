#!/usr/bin/env node
/**
 * Assemble Cloudflare Pages bundle for opae-eval-proxy (agenda.ai-evaluation.org).
 *
 * Combines the built frontend static assets from dist/web/ with the Pages proxy
 * files (_worker.js, _routes.json, _headers, robots.txt) into dist/pages-proxy/.
 * Because _routes.json limits _worker.js exclusively to /api/*, all static asset
 * requests (HTML, JS, CSS, fonts, images, 304 revalidations, SPA fallbacks) are
 * served directly from Cloudflare Pages' unlimited static edge CDN at zero
 * Workers/Pages Function quota cost.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const webDist = path.join(root, 'dist', 'web');
const proxyPublic = path.join(root, 'deploy', 'pages-proxy', 'public');
const outDir = path.join(root, 'dist', 'pages-proxy');

if (!fs.existsSync(path.join(webDist, 'index.html'))) {
  console.error('[build_pages_proxy] Missing dist/web/index.html. Run `npm run build:web` first.');
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// 1. Copy built SPA static assets
fs.cpSync(webDist, outDir, { recursive: true });

// 2. Overlay Cloudflare Pages proxy files
const proxyFiles = ['_worker.js', '_routes.json', '_headers', 'robots.txt'];
for (const file of proxyFiles) {
  const src = path.join(proxyPublic, file);
  if (!fs.existsSync(src)) {
    console.error(`[build_pages_proxy] Missing required proxy file: ${src}`);
    process.exit(1);
  }
  fs.copyFileSync(src, path.join(outDir, file));
}

// 3. Sanity checks
const routes = JSON.parse(fs.readFileSync(path.join(outDir, '_routes.json'), 'utf8'));
if (
  routes.version !== 1 ||
  !Array.isArray(routes.include) ||
  routes.include.length !== 1 ||
  routes.include[0] !== '/api/*'
) {
  console.error('[build_pages_proxy] Invalid _routes.json — expected include: ["/api/*"].');
  process.exit(1);
}

if (fs.existsSync(path.join(outDir, '404.html'))) {
  console.error(
    '[build_pages_proxy] Unexpected 404.html in output directory — this would disable Cloudflare Pages SPA fallback for /admin.'
  );
  process.exit(1);
}

console.log('[build_pages_proxy] Assembled dist/pages-proxy/ with static assets + /api/* _routes.json.');
