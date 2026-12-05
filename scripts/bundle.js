const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const dev = process.argv.includes('--dev');

const textAssets = {
  name: 'text-assets',
  setup(build) {
    build.onResolve({ filter: /\?text$/ }, (args) => ({
      path: path.resolve(args.resolveDir, args.path.slice(0, -'?text'.length)),
      namespace: 'text-asset',
    }));
    build.onLoad({ filter: /.*/, namespace: 'text-asset' }, (args) => ({
      contents: fs.readFileSync(args.path, 'utf8'),
      loader: 'text',
      watchFiles: [args.path],
    }));
  },
};

esbuild
  .build({
    entryPoints: [path.join(rootDir, 'src', 'extension.ts')],
    outfile: path.join(rootDir, 'out', 'extension.js'),
    bundle: true,
    external: ['vscode'],
    format: 'cjs',
    platform: 'node',
    target: 'node18',
    minify: !dev,
    sourcemap: dev,
    plugins: [textAssets],
    logLevel: 'info',
  })
  .catch(() => process.exit(1));
