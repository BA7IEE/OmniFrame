/**
 * Reproducible staging from local, pinned runtime archives. The payload is
 * explicitly allowlisted; development folders and original videos never enter it.
 */
import { join, resolve, basename } from 'node:path'
import { readFile, writeFile, mkdir, cp, copyFile, readdir, unlink } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto'
import { harden } from './harden.mjs'
import { createReadStream, existsSync } from 'node:fs'
import { createPackage, getRawHeader, listPackage } from '@electron/asar'
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit'

const meta = JSON.parse(await readFile('package.json', 'utf8'))
const { version, main, name, productName, description } = meta
const platform = process.argv[2] || 'both'
if (!['mac', 'win', 'both'].includes(platform)) throw Error('Expected mac, win or both')
const win = platform !== 'mac',
  mac = platform !== 'win'
const integration = process.argv.includes('--integration')
const output = resolve(integration ? 'build/exercise' : process.env.OMNI_OUT || 'release')
const client = await readFile('dist/main/index.cjs', 'utf8')
const official = (await readFile('resources/verification.txt', 'utf8')).trim()
if (integration) {
  const temp = createPrivateKey({
    key: await readFile('build/test-authority/temporary.der'),
    type: 'pkcs8',
    format: 'der',
  })
  const verifier = createPublicKey(temp).export({ type: 'spki', format: 'der' }).toString('base64')
  if (!client.includes(verifier) || client.includes(official))
    throw Error('Run npm run build:integration first')
} else if (!client.includes(official)) throw Error('Test build rejected. Run npm run build before packaging.')
const sdk = resolve(process.env.OMNI_SDK || 'build/sdk')
const stage = join(output, '.staging')
const folder = (p) => mkdir(p, { recursive: true })
function cmd(tool, args, opts = {}) {
  return execFileSync(tool, args, { stdio: 'inherit', ...opts })
}
async function verify(file, expected) {
  const h = createHash('sha256')
  for await (const chunk of createReadStream(file)) h.update(chunk)
  const digest = h.digest('hex')
  if (expected && digest !== expected) throw Error('Invalid hash ' + basename(file))
  return digest
}
await verify(
  'resources/models/rf-detr-nano.onnx',
  '0e0e43166d9d7b7adab7b1be1127be910e0809f5e49a1ac7b43e58ace3e33649',
)
const product = join(output, '万帧 OmniFrame.app')
const windows = join(output, 'OmniFrame-Windows-x64')
if ((mac && existsSync(product)) || (win && existsSync(windows)))
  throw Error('请使用新的空输出目录，已有产品不会被覆盖。')
await folder(output)
await folder(stage)
const code = join(stage, 'app')
await folder(code)
await writeFile(
  join(code, 'package.json'),
  JSON.stringify({ name, productName, version, main, description }, null, 2),
)
for (const item of ['main', 'preload', 'ui']) {
  await cp('dist/' + item, join(code, 'dist', item), { recursive: true })
}
const archive = join(stage, 'app.asar')
await createPackage(code, archive)
const hash = createHash('sha256').update(getRawHeader(archive).headerString).digest('hex')
const members = listPackage(archive).map((s) => s.replaceAll('\\', '/'))
const allowed =
  /^\/(?:package\.json|dist(?:\/(?:main|preload)(?:\/index\.cjs)?|\/ui(?:\/index\.html|\/assets(?:\/(?:index-[\w-]+\.(?:js|css)|wechat-[\w-]+\.jpg))?)?)?)$/
if (
  !members.includes('/dist/ui/index.html') ||
  !members.includes('/dist/main/index.cjs') ||
  !members.some((s) => s.endsWith('.jpg')) ||
  members.some((s) => !allowed.test(s))
)
  throw Error('Unexpected asar contents')
const pictures = members.filter((s) => s.endsWith('.jpg'))
if (
  pictures.length !== 1 ||
  (await verify(join(code, pictures[0]))) !== (await verify('resources/contact/wechat.jpg'))
)
  throw Error('Expected the approved activation QR and no other photographs')
const py = resolve(process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python')
const pyroot = execFileSync(
  py,
  ['-c', 'import sysconfig; print(sysconfig.get_paths()["purelib"]);print(sysconfig.get_paths()["stdlib"])'],
  { encoding: 'utf8' },
)
  .trim()
  .split(/\r?\n/)

async function shared(res, pc) {
  await folder(res)
  const placeholder = join(res, 'default_app.asar')
  if (existsSync(placeholder)) await unlink(placeholder)
  await copyFile(archive, join(res, 'app.asar'))
  await folder(join(res, 'models'))
  await copyFile('resources/models/rf-detr-nano.onnx', join(res, 'models', 'rf-detr-nano.onnx'))
  await copyFile('resources/NOTICE.txt', join(res, 'NOTICE.txt'))
  const notes = join(res, 'notices')
  await folder(notes)
  for (const file of ['codec-sources.json', 'THIRD-PARTY.txt'])
    await copyFile(join('resources', file), join(notes, file))
  await copyFile('resources/RF-DETR-LICENSE.txt', join(notes, 'RF-DETR-Nano-Apache-2.0.txt'))
  await copyFile('resources/MODEL.md', join(notes, 'MODEL.md'))
  for (const file of ['LICENSE', 'LICENSES.chromium.html'])
    await copyFile(join('node_modules/electron/dist', file), join(notes, file))
  for (const lib of [
    'react',
    'react-dom',
    'lucide-react',
    '@tanstack/react-virtual',
    '@tanstack/virtual-core',
    'scheduler',
  ]) {
    await copyFile(join('node_modules', lib, 'LICENSE'), join(notes, lib.replace('/', '-') + '.txt'))
  }
  await copyFile('engine/requirements.txt', join(notes, 'analysis-libraries.txt'))
  const deps = pc ? 'build/win-python/packages' : pyroot[0]
  for (const lib of await readdir(deps)) {
    if (!/^(av|pillow|numpy|flatbuffers|packaging|protobuf|pyinstaller)-[\d.]+\.dist-info$/i.test(lib))
      continue
    const from = join(deps, lib)
    for (const file of await readdir(from)) {
      if (!/^licenses?$|^license[.]/i.test(file)) continue
      const to = join(notes, lib.split('.dist-info')[0])
      await folder(to)
      await cp(join(from, file), join(to, file), { recursive: true })
    }
  }
  for (const n of ['LICENSE', 'Privacy.md', 'ThirdPartyNotices.txt'])
    await copyFile(join(deps, 'onnxruntime', n), join(notes, 'onnxruntime-' + n))
  if (!pc) await copyFile(join(pyroot[1], 'LICENSE.txt'), join(notes, 'Python.txt'))
}
if (mac) {
  console.log('Staging macOS arm64')
  const skeleton = resolve('node_modules/electron/dist/Electron.app')
  cmd('ditto', [skeleton, product])
  const res = join(product, 'Contents/Resources')
  await shared(res, false)
  await copyFile('build/omniframe.icns', join(res, 'omniframe.icns'))
  cmd('ditto', [resolve('build/mac-backend/omni-engine'), join(res, 'engine')])
  cmd(py, ['scripts/mac-metadata.py', product, version, hash])
  await harden(product, integration)
  cmd('codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', product])
  cmd('codesign', ['--verify', '--deep', '--strict', product])
  console.log('Verified ' + product)
}

if (win) {
  console.log('Staging Windows x64')
  const electron = join(sdk, 'win-electron.zip')
  const embed = join(sdk, 'win-embed.zip')
  await verify(electron, '7af18e85a1537b832924ae3b0e5146602f2f4f4b0c77c74e4ae0dc251ca338f9')
  await verify(embed, '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3')
  await folder(windows)
  cmd(py, ['-m', 'zipfile', '-e', electron, windows])
  const res = join(windows, 'resources')
  await shared(res, true)
  const runtime = join(res, 'engine')
  await folder(runtime)
  cmd(py, ['-m', 'zipfile', '-e', embed, runtime])
  await writeFile(join(runtime, 'python312._pth'), 'python312.zip\r\n.\r\npackages\r\nimport site\r\n')
  await cp('build/win-python/packages', join(runtime, 'packages'), {
    recursive: true,
    filter: (p) => !['__pycache__', 'tests', 'Scripts'].includes(basename(p)),
  })
  for (const f of await readdir('engine'))
    if (f.endsWith('.py')) await copyFile(join('engine', f), join(runtime, f))
  for (const f of await readdir('build/win-runtime')) {
    if (/^(?:msvcp|vcruntime|concrt).*\.dll$/i.test(f))
      await copyFile(join('build/win-runtime', f), join(runtime, f))
    if (f.endsWith('.dist-info'))
      await cp(join('build/win-runtime', f), join(res, 'notices', f), { recursive: true })
  }
  const src = join(windows, 'electron.exe')
  const bin = NtExecutable.from(await readFile(src))
  const table = NtExecutableResource.from(bin)
  const icon = Data.IconFile.from(await readFile('build/omniframe.ico'))
  const group = Resource.IconGroupEntry.fromEntries(table.entries)[0]
  Resource.IconGroupEntry.replaceIconsForResource(
    table.entries,
    group.id,
    group.lang,
    icon.icons.map((x) => x.data),
  )
  const ver = Resource.VersionInfo.fromEntries(table.entries)[0]
  const [a, b, c] = version.split('.').map(Number)
  ver.setFileVersion(a, b, c, 0, 1033)
  ver.setProductVersion(a, b, c, 0, 1033)
  ver.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      CompanyName: 'OmniFrame',
      FileDescription: productName,
      ProductName: productName,
      OriginalFilename: 'OmniFrame.exe',
      InternalName: 'OmniFrame',
      LegalCopyright: 'OmniFrame',
    },
  )
  ver.outputToResourceEntries(table.entries)
  const integrity = Buffer.from(JSON.stringify([{ file: 'resources\\app.asar', alg: 'sha256', value: hash }]))
  table.entries.push({
    type: 'INTEGRITY',
    id: 'ELECTRONASAR',
    lang: ver.getAllLanguagesForStringValues()[0].lang,
    codepage: ver.getAllLanguagesForStringValues()[0].codepage,
    bin: Uint8Array.from(integrity).buffer,
  })
  table.outputResource(bin)
  await writeFile(join(windows, 'OmniFrame.exe'), Buffer.from(bin.generate()))
  await harden(join(windows, 'OmniFrame.exe'), integration)
  await unlink(src)
  await writeFile(
    join(windows, '使用说明.txt'),
    '\ufeff万帧 OmniFrame ' +
      version +
      '\r\n\r\n请先退出旧版，将整个文件夹解压到本机新的可写位置，双击 OmniFrame.exe。请保留 resources 及其他文件。\r\n将激活页的机器码发给授权方，收到注册码后粘贴激活，或导入授权文件。续期请打开设置里的“授权与续期”。\r\n若显示“备用码”，照常复制申请授权，后续请使用本机同一个 Windows 账户。若无机器码，点“重新检查”，仍失败请反馈版本和故障号。\r\n包内含本机模型和分析组件。激活后建议先在设置里检查本机引擎。\r\n移动筛选存在遗漏和误报，请核对原片。请勿将本机录像或导出内容上传到公共服务。\r\n',
  )
  console.log('Staged ' + windows)
}
