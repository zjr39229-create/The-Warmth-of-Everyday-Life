import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const requireBuild = createRequire(new URL('../../act1-phone/act1-scene/package.json', import.meta.url));
const {build} = requireBuild('esbuild');
await build({
  absWorkingDir: fileURLToPath(new URL('../', import.meta.url)), entryPoints:['src/main.js'],
  outfile:'viewer-local.js', bundle:true, minify:true, format:'iife', target:'es2020',
});
