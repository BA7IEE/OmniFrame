import { build } from 'esbuild'
for (const name of ['main', 'preload']) {
  await build({
    entryPoints: [`src/${name}/index.ts`],
    bundle: true,
    platform: 'node',
    target: 'node24',
    external: ['electron'],
    format: 'cjs',
    outfile: `dist/${name}/index.cjs`,
  })
}
