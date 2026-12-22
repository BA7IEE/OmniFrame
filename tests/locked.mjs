import { mkdtemp, stat, readFile } from 'node:fs/promises'
import { createPublicKey } from 'node:crypto'
import { extractFile, listPackage } from '@electron/asar'
import { getCurrentFuseWire, FuseV1Options as F, FuseState } from '@electron/fuses'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import assert from 'node:assert/strict'
import { launch } from './launch.mjs'
import { ticket, testKey } from './grants.mjs'

const exe = resolve(process.env.OMNI_TEST_EXECUTABLE)
const win = process.platform === 'win32'
const res = win ? join(dirname(exe), 'resources') : join(dirname(exe), '../Resources')
const testRes = win
  ? resolve('build/exercise/OmniFrame-Windows-x64/resources')
  : resolve('build/exercise/万帧 OmniFrame.app/Contents/Resources')
const archive = join(res, 'app.asar')
const testArchive = join(testRes, 'app.asar')
const official = (await readFile('resources/verification.txt', 'utf8')).trim()
const temp = createPublicKey(testKey()).export({ type: 'spki', format: 'der' }).toString('base64')
assert.deepEqual(listPackage(archive), listPackage(testArchive))
for (const path of listPackage(archive)) {
  const file = path.slice(1)
  if (!/\.(cjs|css|js|json|html|jpg)$/.test(file)) continue
  const a = extractFile(archive, file)
  const b = extractFile(testArchive, file)
  if (file.replaceAll('\\', '/') === 'dist/main/index.cjs') {
    assert.ok(a.includes(official) && !a.includes(temp) && b.includes(temp) && !b.includes(official))
    assert.ok(
      a.toString().replace(official, 'KEY') === b.toString().replace(temp, 'KEY'),
      'Application logic must match after normalizing the verification key',
    )
  } else assert.ok(a.equals(b), 'Production UI differs from the test package')
}
console.log('Checked identical UI and desktop logic, independent test and shipping keys.')
const profile = await mkdtemp(join(tmpdir(), 'of-shipping-check-'))
const flags = await getCurrentFuseWire(exe)
for (const k of [F.RunAsNode, F.EnableNodeOptionsEnvironmentVariable, F.EnableNodeCliInspectArguments])
  assert.equal(flags[k], FuseState.DISABLE)
for (const k of [F.OnlyLoadAppFromAsar, F.EnableEmbeddedAsarIntegrityValidation])
  assert.equal(flags[k], FuseState.ENABLE)
const { page, close } = await launch(exe, profile)
try {
  await page.locator('.locked-screen').waitFor()
  await page.locator('.qr-open img').evaluate((img) => img.decode())
  await page.getByRole('button', { name: '放大微信二维码' }).click()
  await page.locator('.qr-large').evaluate((img) => img.decode())
  await page.keyboard.press('Escape')
  await page.locator('.qr-large').waitFor({ state: 'detached' })
  const st = await page.evaluate(() => window.omni.license())
  assert.equal(st.issue, 'missing')
  assert.equal(st.backup, false, 'Normal shipping install must use the original identifier')
  assert.match(st.machine, /^OF(-[A-F0-9]{4}){7}$/)
  await page.getByLabel('注册码', { exact: true }).fill(ticket(st.machine))
  await page.getByRole('button', { name: '激活并进入' }).click()
  await page.getByText(/注册码无效/).waitFor()
  assert.equal((await page.evaluate(() => window.omni.license())).active, false)
  assert.equal(await page.locator('.topbar').count(), 0)
  for (const command of ['workspace', 'choose', 'import', 'export', 'diagnose'])
    await assert.rejects(
      page.evaluate((name) => window.omni[name](), command),
      /无法执行/,
    )
  await assert.rejects(stat(join(profile, 'OmniFrame', 'library.sqlite')), { code: 'ENOENT' })
  await assert.rejects(stat(join(profile, 'activation.json')), { code: 'ENOENT' })
  console.log(
    'Shipping package locked. Test credentials rejected. No workspace, import, analysis or export before activation.',
  )
} finally {
  await close()
}
