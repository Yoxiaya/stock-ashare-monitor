import { build } from 'esbuild';
import { cp, readFile, writeFile } from 'node:fs/promises';
import { Resvg } from '@resvg/resvg-js';
import { Data } from 'resedit';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopEntries = {
  main: 'src/main/index.ts',
  preload: 'src/preload/index.ts',
  'security-search': 'src/renderer/security-search.ts',
  domain: 'src/shared/domain.ts',
  'quote-state': 'src/main/services/quotes.ts',
  calendar: 'src/main/services/calendar.ts',
  subscriptions: 'src/main/services/subscriptions.ts',
  profile: 'src/main/database/profile.ts',
  'window-prefs': 'src/shared/window-prefs.ts',
  'window-edge': 'src/main/window/edge.ts',
  'window-layout': 'src/main/window/layout.ts',
  positions: 'src/shared/positions.ts',
  indicators: 'src/shared/indicators.ts',
  kline: 'src/shared/kline.ts',
  'demo-kline': 'src/shared/demo-kline.ts',
  'chart-prefs': 'src/shared/chart-prefs.ts',
  futu: 'src/main/providers/futu/feed.ts',
  'quote-polling': 'src/main/providers/futu/quote-polling.ts',
  detail: 'src/main/providers/futu/detail.ts',
  permissions: 'src/main/providers/futu/permissions.ts',
  'push-test': 'src/main/providers/futu/push-test.ts',
  klines: 'src/main/providers/futu/kline.ts',
  'credential-store': 'src/main/providers/futu/credential-store.ts',
};

const staticFiles = {
  'index.html': 'src/renderer/index.html',
};

async function buildIcon(outdir) {
  const svg = await readFile('assets/note.svg');
  const file = new Data.IconFile();
  for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
    const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
    if (size === 256) await writeFile(join(outdir, 'icon.png'), png);
    file.icons.push({ data: new Data.RawIconItem(png, size, size, 32) });
  }
  await writeFile(join(outdir, 'icon.ico'), new Uint8Array(file.generate()));
}

export async function buildProject(outdir, rendererOnly = false) {
  const renderer = build({
    entryPoints: ['src/renderer/index.tsx'],
    jsx: 'automatic',
    define: {
      'process.env.NODE_ENV': JSON.stringify(outdir.endsWith('dist-dev') ? 'development' : 'production'),
    },
    minify: !outdir.endsWith('dist-dev'),
    bundle: true,
    platform: 'browser',
    target: 'chrome130',
    outfile: join(outdir, 'renderer.js'),
  });
  const desktop = rendererOnly
    ? undefined
    : build({
        entryPoints: desktopEntries,
        bundle: true,
        platform: 'node',
        target: 'node24',
        external: ['electron'],
        outdir,
      });
  const results = await Promise.allSettled([renderer, desktop]);
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason;
  }
  await buildIcon(outdir);
  await cp('src/renderer/fonts', join(outdir, 'fonts'), { recursive: true });
  await Promise.all(Object.entries(staticFiles).map(([name, source]) => cp(source, join(outdir, name))));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await buildProject('dist');
