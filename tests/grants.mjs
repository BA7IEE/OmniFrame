import { createPrivateKey, randomBytes, sign, generateKeyPairSync, createPublicKey } from 'node:crypto'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const day = 86400000
export const beijing = (ms = Date.now()) => new Date(ms + day / 3).toISOString().slice(0, 10)
export function testKey() {
  const key = createPrivateKey({
    key: readFileSync('build/test-authority/temporary.der'),
    type: 'pkcs8',
    format: 'der',
  })
  assert.notEqual(
    createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64'),
    readFileSync('resources/verification.txt', 'utf8').trim(),
  )
  return key
}
export function ticket(machine, changes = {}, key = testKey()) {
  const {
    product = 'OmniFrame',
    issued = Date.now(),
    end = beijing(Date.now() + day * 30),
    recipient = '隔离验证',
    serial = randomBytes(6).toString('hex').toUpperCase(),
  } = changes
  const part =
    'OF1.' +
    Buffer.from(JSON.stringify([product, machine, issued, end, recipient, serial])).toString('base64url')
  return part + '.' + sign(null, Buffer.from(part), key).toString('base64url')
}
export function independentTicket(machine) {
  return ticket(machine, {}, generateKeyPairSync('ed25519').privateKey)
}
export async function activateForTest(page) {
  const status = await page.evaluate(() => window.omni.license())
  if (status.active) return
  assert.match(status.machine, /^OF(-[A-F0-9]{4}){7}$/)
  await page.getByLabel('注册码', { exact: true }).fill(ticket(status.machine))
  await page.getByRole('button', { name: '激活并进入', exact: true }).click()
  await page.locator('.topbar').waitFor({ timeout: 6500 })
}
