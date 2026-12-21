import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { ticket, independentTicket } from './grants.mjs'

const bundle = await build({
  stdin: {
    contents: "export * from './src/main/activation';export * from './src/shared/activation'",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  platform: 'node',
  bundle: true,
  write: false,
  format: 'esm',
  target: 'node22',
})
const { ActivationStore, machineFromId, verificationKey, midnightAfter, beijingDay } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const day = 86400000
const now = Date.parse('2026-02-28T15:50:00.000Z')
const hardware = '01234567-89AB-CDEF-0123-456789ABCDEF'
const machine = machineFromId('win', hardware),
  foreign = machineFromId('mac', hardware)
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const key = verificationKey(publicKey.export({ type: 'spki', format: 'der' }).toString('base64'))
const dir = () => mkdtempSync(join(tmpdir(), 'of-auth-test-'))
const grant = (patch = {}, id = machine) =>
  ticket(id, { issued: now, end: '2026-02-28', ...patch }, privateKey)
test('device code is stable, independent across systems, and excludes the raw identifier', () => {
  assert.match(machine, /^OF(-[0-9A-F]{4}){7}$/)
  assert.notEqual(machine, foreign)
  assert.ok(!machine.includes(hardware.split('-')[0]))
  assert.equal(machineFromId('win', hardware.toLowerCase()), machine)
  assert.equal(machineFromId('mac', '0'.repeat(32)), '')
  assert.equal(machineFromId('win', 'unknown'), '')
  const empty = new ActivationStore(dir(), key, '')
  assert.equal(empty.status(now).issue, 'device')
  assert.throws(() => empty.install(grant(), now), /机器标识/)
})
test('deadline is inclusive in Beijing, with leap days and a hard boundary at midnight', () => {
  assert.equal(beijingDay(now), '2026-02-28')
  assert.equal(midnightAfter('2026-02-28'), now + 600000)
  assert.ok(Number.isNaN(midnightAfter('2026-02-29')))
  assert.ok(Number.isNaN(midnightAfter('2026-04-31')))
  assert.equal(midnightAfter('2028-02-29'), Date.parse('2028-02-29T16:00:00Z'))
  const folder = dir(),
    store = new ActivationStore(folder, key, machine)
  assert.equal(store.status(now).issue, 'missing')
  const code = grant()
  const s = store.install(code.slice(0, 45) + '\n' + code.slice(45), now)
  assert.equal(s.active, true)
  assert.equal(s.remaining, 1)
  assert.equal(store.status(now + 599999).active, true)
  assert.equal(store.status(now + 600000).issue, 'expired')
  const next = new ActivationStore(folder, key, machine)
  assert.equal(next.status(now).issue, 'expired')
  assert.equal(next.status(now + 600000).issue, 'expired')
  assert.throws(() => next.install(code, now + 600000), /到期/)
  assert.equal(next.install(grant({ end: '2026-03-02' }), now + 600000).remaining, 2)
})
test('no indefinite, altered, foreign, future or anonymous grants', () => {
  const s = new ActivationStore(dir(), key, machine)
  const code = grant()
  for (const bad of [
    null,
    {},
    '',
    'A'.repeat(5000),
    code.slice(0, -2),
    code.slice(0, -4) + '!' + code.slice(-3),
    independentTicket(machine),
    grant({ end: null }),
    grant({ end: '永久' }),
    grant({ end: '2026-02-29' }),
    grant({ end: '2026-02-27' }),
    grant({ recipient: '' }),
    grant({ product: 'Another' }),
    grant({ serial: '????' }),
  ])
    assert.throws(() => s.install(bad, now), /注册码无效/)
  assert.throws(() => s.install(grant({}, foreign), now), /另一台电脑/)
  assert.throws(() => s.install(grant({ issued: now + day, end: '2026-03-07' }), now), /校准/)
  assert.equal(s.status(now).active, false)
})
test('updates are durable and a failed renewal cannot replace or shorten valid access', () => {
  const folder = dir(),
    s = new ActivationStore(folder, key, machine)
  const initial = grant({ end: '2026-05-01' })
  const serial = s.install(initial, now).serial
  assert.equal(s.install(initial, now).serial, serial)
  assert.throws(() => s.install(grant(), now), /延长/)
  assert.throws(() => s.install(grant({ end: '2026-06-05' }, foreign), now), /另一台/)
  const restored = new ActivationStore(folder, key, machine)
  assert.equal(restored.status(now).serial, serial)
  assert.equal(restored.install(grant({ end: '2026-06-05' }), now).validThrough, '2026-06-05')
  const file = join(folder, 'activation.json')
  const data = readFileSync(file, 'utf8')
  assert.equal(data.includes(hardware), false)
  assert.equal(new ActivationStore(folder, key, foreign).status(now).issue, 'machine')
  writeFileSync(file, data.slice(0, -10))
  assert.equal(new ActivationStore(folder, key, machine).status(now).issue, 'invalid')
})
test('large clock rollback is noticed across launches', () => {
  const folder = dir(),
    s = new ActivationStore(folder, key, machine)
  s.install(grant({ end: '2026-05-01' }), now)
  assert.ok(s.status(now + day).active)
  const restored = new ActivationStore(folder, key, machine)
  assert.equal(restored.status(now).issue, 'clock')
  assert.equal(restored.status(now + day).active, true)
})
