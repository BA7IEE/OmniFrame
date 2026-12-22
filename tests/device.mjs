/** Block only the test process's device readers. No registry, OS policy or
 * application archive is changed. Never print identifiers or signed codes. */
import assert from 'node:assert/strict'
import { readFile, writeFile, stat } from 'node:fs/promises'
import { join, dirname, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { build } from 'esbuild'
import { start, dir, output } from './harness.mjs'
import { activateForTest } from './grants.mjs'

const win = process.platform === 'win32'
const entry = join(output, 'restricted.cjs')
const size = [1000, 660]
const options = { size, activate: false }
const status = (run) => run.page.evaluate(() => window.omni.license())
const fits = async (run) =>
  assert.ok(
    await run.page
      .locator('.lock-main')
      .evaluate((n) => n.scrollWidth <= n.clientWidth && n.scrollHeight <= n.clientHeight + 1),
  )
const missing = async (file) => assert.rejects(stat(file), { code: 'ENOENT' })

await writeFile(
  entry,
  `
  const {app} = require('electron')
  const cp = require('node:child_process')
  app.getAppPath = () => ${JSON.stringify(resolve('.'))}
  const exec = cp.execFile
  cp.execFile = function(file, args, ...rest) {
    if (!globalThis.allowDevice && ['python.exe','reg.exe','ioreg'].includes(require('node:path').basename(file))) {
      return setImmediate(rest.at(-1), new Error('Access denied'), '')
    }
    return exec.call(this,file,args,...rest)
  }
  require(${JSON.stringify(resolve('dist/main/index.cjs'))})
`,
)

// On a normal Windows runner prove the bundled Python reader and the old
// command agree, without allowing either to substitute for the other.
async function verifyWindowsReaders(expected) {
  const built = await build({
    entryPoints: ['src/main/device.ts'],
    platform: 'node',
    bundle: true,
    write: false,
    format: 'esm',
  })
  const { nativeCode } = await import(
    'data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64')
  )
  const python = process.env.OMNI_TEST_EXECUTABLE
    ? join(dirname(process.env.OMNI_TEST_EXECUTABLE), 'resources', 'engine', 'python.exe')
    : resolve('.venv/Scripts/python.exe')
  for (const direct of [true, false]) {
    const result = await nativeCode('win32', python, async (file, args) => {
      if ((file === python) !== direct) throw Error('Disabled for independent read')
      return (await promisify(execFile)(file, args, { windowsHide: true, timeout: 5000 })).stdout
    })
    assert.ok(result && result === expected, 'Reader did not reproduce the existing Windows machine code')
  }
  console.log('Both Windows readers independently matched the desktop.')
}

const normal = await start(options)
let original
try {
  original = await status(normal)
  assert.equal(original.backup, false)
  assert.equal(original.issue, 'missing')
  if (win) await verifyWindowsReaders(original.machine)
  await activateForTest(normal.page)
} finally {
  await normal.finish()
}
const record = join(dir, 'activation.json')
const previous = await readFile(record)
const retry = await start({ ...options, entry })
try {
  const failed = await status(retry)
  assert.equal(failed.fault, win ? 'W01' : 'M01')
  assert.equal(failed.active, false)
  assert.equal(failed.machine, '')
  await missing(join(dir, 'device-v1.bin'))
  await retry.page.getByText(/故障号 [WM]01/).waitFor()
  await fits(retry)
  await retry.shot('device-error')
  await retry.btn('重新检查').click()
  await retry.page.getByRole('status').filter({ hasText: '问题仍然存在' }).waitFor()
  assert.ok((await readFile(record)).equals(previous))
  await retry.app.evaluate(() => {
    globalThis.allowDevice = true
  })
  await retry.btn('重新检查').click()
  await retry.page.locator('.topbar').waitFor()
  const next = await status(retry)
  assert.ok(next.active && !next.backup && next.machine === original.machine)
  console.log('Blocked existing license preserved. Live retry restored original activation without restart.')
} finally {
  await retry.finish()
}

if (win) {
  const profile = join(output, 'restricted-profile')
  const first = await start({ ...options, entry, profile })
  let backup
  try {
    const initial = await status(first)
    assert.equal(initial.issue, 'missing')
    assert.equal(initial.backup, true)
    assert.ok(
      !initial.active &&
        initial.machine !== original.machine &&
        /^OF(-[A-F0-9]{4}){7}$/.test(initial.machine),
    )
    backup = initial.machine
    await first.page.locator('.backup-label').waitFor()
    await fits(first)
    await first.shot('backup')
    await assert.rejects(first.state(), /无法执行/)
    await first.app.evaluate(({ clipboard }) => {
      clipboard.writeText = async (value) => {
        globalThis.testClip = value
      }
    })
    await first.btn('复制机器码').click()
    await first.page.getByText('已复制', { exact: true }).waitFor()
    assert.ok((await first.app.evaluate(() => globalThis.testClip)) === backup)
    await missing(join(profile, 'activation.json'))
    assert.ok((await stat(join(profile, 'device-v1.bin'))).size > 0)
  } finally {
    await first.finish()
  }
  // Restart on the real packaged runtime with normal access before and after activation.
  for (const activated of [false, true]) {
    const reopened = await start({ ...options, profile })
    try {
      const next = await status(reopened)
      assert.ok(next.backup && next.machine === backup && next.active === activated)
      if (!activated) await activateForTest(reopened.page)
      assert.ok((await status(reopened)).active)
    } finally {
      await reopened.finish()
    }
  }
  console.log(
    'Windows protected backup copied, survived reader recovery, authorized and reopened successfully.',
  )
}
