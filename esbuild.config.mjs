import * as esbuild from 'esbuild';

const isWatch = process.argv.includes('--watch');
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
  sourcemap: 'inline',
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
