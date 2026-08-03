const esbuild = require('esbuild');
const fs = require('node:fs/promises');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');

async function main() {
  const outputDirectory = path.join(projectRoot, 'dist');
  await fs.mkdir(outputDirectory, { recursive: true });
  await esbuild.build({
    entryPoints: [path.join(projectRoot, 'src', 'extension.ts')],
    outfile: path.join(outputDirectory, 'extension.js'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    minify: true,
    keepNames: true,
    sourcemap: false,
    legalComments: 'none',
  });
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
