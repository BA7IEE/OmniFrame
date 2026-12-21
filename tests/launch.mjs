import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'

/** Only the Chromium window is automated in a release. Main process inspection stays off. */
export async function launch(executable, profile) {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const args = [
    '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1',
    '--no-first-run',
    '--mute-audio',
  ]
  if (profile) args.push('--user-data-dir=' + profile)
  const processRef = spawn(resolve(executable), args, { env, stdio: ['ignore', 'ignore', 'pipe'] })
  let browser
  const exit = once(processRef, 'exit').catch(() => {})
  const close = async () => {
    for (const page of browser?.contexts()[0]?.pages() || []) await page.close().catch(() => {})
    await browser?.close().catch(() => {})
    const timer = setTimeout(() => {
      if (processRef.exitCode === null) processRef.kill()
    }, 3500)
    await exit
    clearTimeout(timer)
  }
  try {
    let timer
    const url = await new Promise((done, fail) => {
      let stderr = ''
      processRef.on('error', fail)
      processRef.on('exit', (n) => fail(Error('Desktop exited before it was ready: ' + n)))
      timer = setTimeout(() => fail(Error('Desktop startup timed out')), 18000)
      processRef.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk.toString()).slice(-5000)
        const found = /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-f0-9-]+)/.exec(
          stderr,
        )
        if (found) done(found[1])
      })
    }).finally(() => clearTimeout(timer))
    browser = await chromium.connectOverCDP(url, { timeout: 12000 })
    const context = browser.contexts()[0]
    const page = context.pages()[0] || (await context.waitForEvent('page', { timeout: 15000 }))
    assert.ok(page)
    page.setDefaultTimeout(10000)
    await page.waitForLoadState('domcontentloaded')
    return { page, close }
  } catch (e) {
    await close()
    throw e
  }
}
