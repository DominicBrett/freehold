// Bundles the renderer into dist/ with esbuild.
import { build } from 'esbuild';
import { mkdirSync, copyFileSync, cpSync, rmSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [join(root, 'src/renderer/app.js')],
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  minify: process.argv.includes('--dev') ? false : true,
  sourcemap: process.argv.includes('--dev'),
  outfile: join(dist, 'app.js'),
  logLevel: 'info',
});
for (const f of ['index.html', 'styles.css']) copyFileSync(join(root, 'src/renderer', f), join(dist, f));
cpSync(join(root, 'src/renderer/art'), join(dist, 'art'), { recursive: true });
cpSync(join(root, 'src/renderer/video'), join(dist, 'video'), { recursive: true });
// Start clean so that a track removed from the game doesn't ship in the installer.
rmSync(join(dist, 'audio'), { recursive: true, force: true });
cpSync(join(root, 'src/audio/assets'), join(dist, 'audio'), { recursive: true });
console.log('Renderer built to dist/');
