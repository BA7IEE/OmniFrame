import sharp from 'sharp'
import toIco from 'png-to-ico'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
const set = 'build/OmniFrame.iconset'
await mkdir(set, { recursive: true })
const src = await readFile('resources/icon.svg')
for (const n of [16, 32, 128, 256, 512]) {
  for (const k of [1, 2])
    await sharp(src)
      .resize(n * k, n * k)
      .png()
      .toFile(`${set}/icon_${n}x${n}${k > 1 ? '@2x' : ''}.png`)
}
if (process.platform === 'darwin') execFileSync('iconutil', ['-c', 'icns', set, '-o', 'build/omniframe.icns'])
const sizes = await Promise.all(
  [16, 24, 32, 48, 64, 128, 256].map((width) =>
    sharp(src).extract({ left: 66, top: 66, width: 892, height: 892 }).resize(width, width).png().toBuffer(),
  ),
)
await writeFile('build/omniframe.ico', await toIco(sizes))
