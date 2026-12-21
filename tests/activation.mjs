/** On the isolated build only, simulate the date changing within the Electron
 * main process. Never change the OS clock or the production verification key. */
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { writeFile, readFile, stat } from 'node:fs/promises'
import { start, output, dir, delay } from './harness.mjs'
import { beijing, ticket, independentTicket } from './grants.mjs'

const fixture = join(output, 'test-input')
execFileSync(
  resolve(process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python'),
  ['tests/fixtures.py', fixture],
  { stdio: 'inherit' },
)
const contact = (await readFile('resources/contact/wechat.txt', 'utf8')).trim()
const { app, page, picker, btn, state, shot, finish } = await start({ size: [1000, 660], activate: false })
const status = () => page.evaluate(() => window.omni.license())
const day = 86400000
const appClock = async (delta) =>
  app.evaluate(({ powerMonitor }, delta) => {
    globalThis.ofDateNow ??= Date.now
    Date.now = delta ? () => globalThis.ofDateNow() + delta : globalThis.ofDateNow
    powerMonitor.emit('resume')
  }, delta)
const wait = async (test, n = 10000) => {
  const end = Date.now() + n
  while (Date.now() < end) {
    const s = await state()
    if (test(s)) return s
    await delay(150)
  }
  throw Error('Expected task state not reached')
}
try {
  page.setDefaultTimeout(10000)
  await page.locator('.locked-screen').waitFor()
  const locked = await status()
  assert.equal(locked.issue, 'missing')
  assert.match(locked.machine, /^OF(-[0-9A-F]{4}){7}$/)
  await page.locator('.qr-open img').evaluate((img) => img.decode())
  assert.equal(await page.locator('.wechat-number strong').innerText(), contact)
  assert.ok(
    await page
      .locator('.lock-main')
      .evaluate((n) => n.scrollWidth <= n.clientWidth && n.scrollHeight <= n.clientHeight + 1),
  )
  await btn('放大微信二维码').click()
  await page.locator('.qr-large').evaluate((img) => img.decode())
  await page.keyboard.press('Escape')
  await page.locator('.qr-large').waitFor({ state: 'detached' })
  // Intercept writes only in this test so the operator's clipboard is untouched.
  await app.evaluate(({ clipboard }) => {
    clipboard.writeText = (value) => {
      globalThis.ofClipboard = value
    }
  })
  await btn('复制微信号').click()
  assert.equal(await app.evaluate(() => globalThis.ofClipboard), contact)
  await btn('复制机器码').click()
  assert.ok((await app.evaluate(() => globalThis.ofClipboard)) === locked.machine)
  await assert.rejects(state(), /无法执行/)
  await assert.rejects(stat(join(dir, 'OmniFrame', 'library.sqlite')), { code: 'ENOENT' })
  await shot('activation')
  const code = page.locator('#activation-code')
  const enter = async (text, issue) => {
    await code.fill(text)
    await btn('激活并进入').click()
    await page.locator('.license-issue').filter({ hasText: issue }).waitFor()
    assert.equal((await status()).active, false)
  }
  const other = locked.machine.replace(/^OF-./, (s) => (s === 'OF-A' ? 'OF-B' : 'OF-A'))
  await enter(ticket(other), '另一台')
  await enter(independentTicket(locked.machine), '无效')
  await enter(
    ticket(locked.machine, { issued: Date.now() - day * 5, end: beijing(Date.now() - day * 2) }),
    '已到期',
  )
  await appClock(-3 * day)
  const trial = ticket(locked.machine, {
    issued: Date.now() - day * 3 - 5000,
    end: beijing(Date.now() - day * 2),
  })
  const file = join(output, 'offline.oflicense')
  await writeFile(file, trial)
  await picker([file])
  await btn('导入授权文件').click()
  await page.waitForFunction(
    (expected) => document.querySelector('#activation-code')?.value === expected,
    trial,
  )
  assert.ok((await code.inputValue()) === trial)
  await btn('激活并进入').click()
  await page.locator('.topbar').waitFor()
  assert.ok((await status()).active)
  await picker([fixture])
  await btn('选择文件夹').click()
  await btn('开始分析').click()
  await page.locator('.work').waitFor()
  const initial = await wait((w) => w.sources.some((s) => s.status === 'running'))
  const project = initial.current
  assert.equal(initial.sources.length, 2)
  // The date moves past midnight during processing.
  await appClock(0)
  await page.locator('.locked-screen').waitFor()
  const expired = await status()
  assert.equal(expired.issue, 'expired')
  await page.locator('.qr-open img').evaluate((img) => img.decode())
  await assert.rejects(state(), /无法执行/)
  await assert.rejects(
    page.evaluate(() => window.omni.diagnose()),
    /无法执行/,
  )
  await shot('expired')
  await code.fill(ticket(locked.machine, { end: beijing(Date.now() + 7 * day) }))
  await btn('续期并进入').click()
  await page.locator('.work').waitFor()
  const restored = await state()
  assert.equal(restored.current, project)
  assert.equal(restored.sources.length, 2)
  assert.ok(restored.sources.some((f) => f.status === 'paused'))
  assert.ok(restored.sources.every((f) => ['paused', 'done'].includes(f.status)))
  await btn('设置').click()
  await btn('授权与续期').click()
  const renewal = page.getByRole('dialog', { name: '授权与续期' })
  await renewal.waitFor()
  await renewal.locator('.qr-open img').evaluate((img) => img.decode())
  await renewal.getByRole('button', { name: '放大微信二维码' }).click()
  await page.locator('.qr-large').evaluate((img) => img.decode())
  await page.keyboard.press('Escape')
  await page.locator('.qr-large').waitFor({ state: 'detached' })
  await renewal.waitFor()
  const current = await status()
  await code.fill(trial)
  await btn('确认续期').click()
  await page.locator('.license-issue').filter({ hasText: /到期/ }).waitFor()
  assert.equal((await status()).serial, current.serial)
  const through = beijing(Date.now() + 60 * day)
  await code.fill(ticket(locked.machine, { end: through }))
  await btn('确认续期').click()
  await renewal.waitFor({ state: 'detached' })
  assert.equal((await status()).validThrough, through)
  await page.keyboard.press('Escape')
  await page.locator('aside').getByRole('button', { name: '继续分析', exact: true }).click()
  const finished = await wait((w) => w.sources.every((s) => s.status === 'done'), 180000)
  assert.equal(finished.current, project)
  assert.equal(finished.hits.length, 1)
  assert.ok(finished.hits[0].labels.includes(3))
  console.log(
    'Activation, contact, file import, in-flight expiry, renewal, preserved work and resumed analysis passed.',
  )
} catch (e) {
  await shot('failed').catch(() => {})
  throw e
} finally {
  await finish()
}
