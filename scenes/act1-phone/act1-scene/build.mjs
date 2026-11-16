// Build: bundles src/main.js (ESM) into a classic IIFE and inlines it into a
// single self-contained index.html that runs from file:// with no server.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.dirname(new URL(import.meta.url).pathname.replace(/^\//, ''));
const watch = process.argv.includes('--watch');
const minify = process.argv.includes('--minify');

const options = {
  entryPoints: [path.join(ROOT, 'src/main.js')],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  outfile: path.join(ROOT, 'build/bundle.js'),
  loader: { '.glsl': 'text', '.glb': 'base64', '.jsx': 'jsx' },
  jsx: 'automatic',
  legalComments: 'none',
  minify,
  logLevel: 'warning',
  sourcemap: false,
};

function inlineBundle() {
  const js = fs.readFileSync(path.join(ROOT, 'build/bundle.js'), 'utf8');
  const tpl = fs.readFileSync(path.join(ROOT, 'src/page.html'), 'utf8');
  const out = tpl.replace('<!--__BUNDLE__-->', () => `<script>\n${js}\n</script>`);
  const tmp = path.join(ROOT, 'index.html.tmp');
  fs.writeFileSync(tmp, out);
  fs.renameSync(tmp, path.join(ROOT, 'index.html'));
  console.log(`[build] index.html ${(out.length / 1024).toFixed(0)} KB`);
}

if (watch) {
  const ctx = await esbuild.context({
    ...options,
    plugins: [{
      name: 'inline',
      setup(build) {
        build.onEnd((result) => {
          if (result.errors.length === 0) inlineBundle();
        });
      },
    }],
  });
  await ctx.watch();
  console.log('[build] watching...');
} else {
  await esbuild.build(options);
  inlineBundle();
}
