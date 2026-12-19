import { build } from 'esbuild';
import { mkdir, cp, copyFile, writeFile } from 'node:fs/promises';
import { icon } from '../src/icons.js';

await mkdir('dist', { recursive: true });
await cp('public', 'dist', { recursive: true });
await copyFile(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'dist/inter.woff2',
);
await copyFile('node_modules/@fontsource-variable/inter/LICENSE', 'dist/inter-LICENSE.txt');
await copyFile('data/streets.json', 'dist/streets.json');
await writeFile(
  'dist/map-source.txt',
  `© OpenStreetMap contributors
https://www.openstreetmap.org/copyright
The derived Melbourne street database in streets.json is offered under ODbL 1.0.
https://opendatacommons.org/licenses/odbl/1-0/
Source, processing, attribution and reproducibility
https://github.com/loaff123/melbourne-bus-bridge/blob/main/docs/MAP.md
`,
);
const favicon = icon('tram', 32)
  .replace('currentColor', '#fff')
  .replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
  .replace('><path', '><rect width="24" height="24" stroke="none" fill="#285aea" rx="6"/><path');
await writeFile('dist/tram.svg', favicon);
await writeFile('dist/.nojekyll', '');
await build({
  entryPoints: ['src/app.js'],
  outfile: 'dist/app.js',
  bundle: true,
  format: 'iife',
  minify: true,
  target: ['es2022'],
  legalComments: 'eof',
  logLevel: 'info',
});
