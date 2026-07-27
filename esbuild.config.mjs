import * as esbuild from 'esbuild';

const isWatch = process.argv.includes('--watch');
const isDev = isWatch || process.env.NODE_ENV === 'development';
const onRebuild = (result) => {
  if (result.errors.length === 0) {
    console.log(`build complete at ${new Date().toTimeString().slice(0, 8)}`);
  }
};

const config = {
  entryPoints: ['src/extension.ts'],
  outfile: 'out/extension.js',
  bundle: true,
  target: 'node20',
  platform: 'node',
  format: 'cjs',
  // Watch / dev: inline source maps so DevTools can trace lines straight to .ts.
  // Production `vsce package`: external maps (or none) — inlining inflates the
  // .vsix 2–3× and exceeds the documented < 200 KB budget.
  sourcemap: isDev ? 'inline' : 'external',
  external: ['vscode'],
};

if (isWatch) {
  const context = await esbuild.context({
    ...config,
    plugins: [{
      name: 'rebuild-log',
      setup(build) {
        build.onEnd(onRebuild);
      },
    }],
  });
  await context.watch();
} else {
  onRebuild(await esbuild.build(config));
}
