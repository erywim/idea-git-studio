import esbuild from 'esbuild';

const isWatch = process.argv.includes('--watch');
const isProd = process.argv.includes('--production') || !isWatch;

/** @type {import('esbuild').BuildOptions} */
const extensionConfig = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  sourcemap: !isProd,
  minify: isProd,
  logLevel: 'info',
};

/** @type {import('esbuild').BuildOptions} */
const webviewConfig = {
  entryPoints: {
    gitPanel: 'webview/src/entries/gitPanel.tsx',
    commitPanel: 'webview/src/entries/commitPanel.tsx',
    diffViewer: 'webview/src/entries/diffViewer.tsx',
    mergeEditor: 'webview/src/entries/mergeEditor.tsx',
    pushPanel: 'webview/src/entries/pushPanel.tsx',
  },
  bundle: true,
  outdir: 'dist/webview',
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  sourcemap: !isProd,
  minify: isProd,
  jsx: 'automatic',
  loader: {
    '.css': 'css',
    '.svg': 'dataurl',
  },
  define: {
    'process.env.NODE_ENV': isProd ? '"production"' : '"development"',
  },
  logLevel: 'info',
};

async function main() {
  if (isWatch) {
    const [extCtx, webCtx] = await Promise.all([
      esbuild.context(extensionConfig),
      esbuild.context(webviewConfig),
    ]);
    await Promise.all([extCtx.watch(), webCtx.watch()]);
    console.log('[esbuild] Watching extension & webview bundles...');
    return;
  }

  await Promise.all([
    esbuild.build(extensionConfig),
    esbuild.build(webviewConfig),
  ]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
