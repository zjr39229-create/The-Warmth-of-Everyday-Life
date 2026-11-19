// Build: bundles src/main.js (ESM) into a classic IIFE and inlines it into a
// single self-contained index.html that runs from file:// with no server.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.dirname(new URL(import.meta.url).pathname.replace(/^\//, ''));
const watch = process.argv.includes('--watch');
const minify = process.argv.includes('--minify');
// 开发用：--out=<相对/绝对路径> 把内联产物写到别处，**不覆盖 canonical index.html**
// （多工作流并行改 src 时的唯一安全做法；canonical 只由 Lead 构建）
const outArg = (process.argv.find((a) => a.startsWith('--out=')) || '').slice('--out='.length);
const OUT_FILE = outArg ? path.resolve(ROOT, outArg) : path.join(ROOT, 'index.html');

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
  // 钉住 esbuild 的相对路径基准：从仓库根/任意 cwd 构建都逐字节等价
  // （否则 esbuild 用 cwd 生成路径标签，产物差 ~2.5KB、md5 不同；事故见 recon 04 §2）
  absWorkingDir: ROOT,
};

function inlineBundle() {
  const js = fs.readFileSync(path.join(ROOT, 'build/bundle.js'), 'utf8');
  const tpl = fs.readFileSync(path.join(ROOT, 'src/page.html'), 'utf8');
  const out = tpl.replace('<!--__BUNDLE__-->', () => `<script>\n${js}\n</script>`);
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const tmp = OUT_FILE + '.tmp';
  fs.writeFileSync(tmp, out);
  fs.renameSync(tmp, OUT_FILE);
  console.log(`[build] ${path.relative(ROOT, OUT_FILE)} ${(out.length / 1024).toFixed(0)} KB`);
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
