import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
export async function assets() {
  const ui = await build({
    entryPoints: ['web/ui.js'],
    bundle: true,
    format: 'esm',
    minify: true,
    write: false,
  })
  const files = { '/ui.js': ['text/javascript', ui.outputFiles[0].contents] }
  for (const [url, src, type] of [
    ['/', 'web/index.html', 'text/html; charset=utf-8'],
    ['/style.css', 'web/style.css', 'text/css'],
    ['/plates.webp', 'web/plates.webp', 'image/webp'],
    ['/genie.svg', 'web/genie.svg', 'image/svg+xml'],
    ['/basket.svg', 'web/basket.svg', 'image/svg+xml'],
    [
      '/dm.woff2',
      'node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2',
      'font/woff2',
    ],
    [
      '/fraunces.woff2',
      'node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-italic.woff2',
      'font/woff2',
    ],
  ])
    files[url] = [type, readFileSync(src)]
  return files
}
