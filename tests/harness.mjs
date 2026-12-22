import { _electron as electron } from 'playwright'
import { mkdir, writeFile, mkdtemp, realpath } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { strict as assert } from 'node:assert'
import { activateForTest } from './grants.mjs'

export const output = process.env.OMNI_TEST_OUTPUT || (await mkdtemp(join(tmpdir(), 'omniframe-e2e-')))
await mkdir(output, { recursive: true, mode: 0o700 })
await writeFile(
  join(output, 'TEST-LIFECYCLE.txt'),
  new Date().toISOString() +
    ' OmniFrame tests, isolated desktop profile and local review outputs. Local only, disposable after validation.',
)
export const dir = join(output, 'profile')
export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function start({ size = [1440, 900], activate = true, entry, profile = dir } = {}) {
  const packaged = !entry && process.env.OMNI_TEST_EXECUTABLE && resolve(process.env.OMNI_TEST_EXECUTABLE)
  const args = ['--user-data-dir=' + profile, '--mute-audio', '--no-first-run']
  if (!packaged) args.push(resolve(entry || '.'))
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({ args, env, executablePath: packaged || undefined, timeout: 30000 })
  const errors = []
  app.process().stderr.on('data', (b) => {
    const err = b.toString().trim()
    if (/JavaScript error|uncaught|TypeError|UnhandledPromiseRejection/.test(err))
      console.error(err.substring(0, 250))
  })
  try {
    const page = await app.firstWindow({ timeout: 14000 })
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.log('page error', e.message.slice(0, 230))
    })
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.log('console', msg.text().slice(0, 200))
    })
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('unexpected remote request')
    })
    const setWindow = async (size) => {
      await app.evaluate(({ BrowserWindow, app }, [w, h]) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.webContents.setBackgroundThrottling(false)
        if (win.isVisible()) {
          win.setContentSize(w, h, false)
          win.hide()
        }
        app.dock?.hide()
      }, size)
      await page.setViewportSize({ width: size[0], height: size[1] })
      await delay(160)
    }
    await setWindow(size)
    await page.waitForLoadState('domcontentloaded')
    // The byte-range stream of an open video can stay active on a paused frame.
    await page.waitForLoadState('networkidle', { timeout: 1600 }).catch(() => {})
    const path = await app.evaluate(({ app }) => app.getPath('userData'))
    assert.equal(await realpath(path), await realpath(profile), 'test requires isolated user data')
    if (activate) {
      await activateForTest(page)
      await page.locator('.topbar').waitFor({ timeout: 8000 })
    }
    console.log('window', page.url(), await page.evaluate(() => [innerWidth, innerHeight, document.title]))
    const shot = async (name) => {
      await delay(200)
      await page.screenshot({
        path: join(output, name + '.png'),
        animations: 'disabled',
        scale: 'css',
        timeout: 10000,
      })
    }
    const picker = async (paths) =>
      app.evaluate(({ dialog }, paths) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: paths })
      }, paths)
    const state = () => page.evaluate(() => window.omni.workspace())
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const text = () => page.locator('body').innerText()
    const check = async () => {
      const layout = await page.evaluate(() =>
        Array.from(
          document.querySelectorAll(
            '.work-center,.results,.player,.topbar,.player-tools,.target-line,.tab-line,.transport,.modal-content,.modal-actions,.capture,.queue',
          ),
        )
          .filter((n) => n.scrollWidth > n.clientWidth + 2)
          .map((n) => [n.className, n.clientWidth, n.scrollWidth]),
      )
      if (layout.length) console.log('layout overflow', layout.slice(0, 6))
      return layout
    }
    const finish = async () => {
      await app.close()
      assert.deepEqual(errors, [])
    }
    return { app, page, setWindow, check, shot, picker, state, btn, text, finish }
  } catch (e) {
    await app.close().catch(() => {})
    throw e
  }
}
