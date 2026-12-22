import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { ticket, independentTicket } from './grants.mjs'

const bundle = await build({
  stdin: {
    contents:
      "export * from './src/main/activation';export * from './src/main/device';export * from './src/shared/activation'",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  platform: 'node',
  bundle: true,
  write: false,
  format: 'esm',
  target: 'node22',
})
const { ActivationStore, machineFromId, verificationKey, midnightAfter, beijingDay, nativeCode, readDevice } =
  await import(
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
  // Fixed vectors from 0.2.0, using a synthetic identifier.
  assert.equal(machine, 'OF-6DAE-1B9B-44DE-8E4D-1376-403F-9D3D')
  assert.equal(foreign, 'OF-6DED-8022-67C8-FE0B-F643-0ADC-883C')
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
test('Windows can read MachineGuid with no reg.exe and tolerates older Unicode output', async () => {
  const python = 'C:\\万帧 测试\\engine\\python.exe'
  const direct = await nativeCode('win32', python, async (path, args) => {
    assert.equal(path, python)
    assert.deepEqual(args.slice(0, 4), ['-I', '-S', '-B', '-c'])
    assert.ok(args[4].includes('KEY_QUERY_VALUE | winreg.KEY_WOW64_64KEY'))
    return '  {' + hardware.toLowerCase() + '}\r\n'
  })
  assert.equal(direct, machine)
  for (const encoding of ['utf8', 'utf16le']) {
    const command = await nativeCode('win32', python, async (path, args) => {
      if (path === python) throw Error('ENOENT')
      assert.match(path, /reg\.exe$/)
      assert.equal(args.at(-1), '/reg:64')
      const line = '注册表\r\n    MachineGuid  \tREG_SZ   {' + hardware + '}\r\n'
      return Buffer.from(line, encoding).toString()
    })
    assert.equal(command, machine)
  }
  for (const bad of [
    '',
    '拒绝访问',
    'MachineGuid REG_SZ ' + '0'.repeat(32),
    'xMachineGuid REG_SZ ' + hardware,
    'MachineGuid REG_SZ ' + hardware + 'broken',
    'Random REG_SZ ' + hardware,
    'MachineGuid REG_SZ ' + 'f'.repeat(32),
  ]) {
    assert.equal(await nativeCode('win32', python, async () => bad), '')
  }
  assert.equal(await nativeCode('darwin', '', async () => '"IOPlatformUUID" = "' + hardware + '"'), foreign)
})

// Opaque handles stand in for OS-protected buffers. A different account cannot open one.
function account() {
  const stored = new Map()
  return {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (value) => {
      const token = 'handle-' + stored.size
      stored.set(token, value)
      return Buffer.from(token)
    },
    decryptStringAsync: async (data) => {
      const result = stored.get(data.toString())
      if (!result) throw Error('not available')
      return { result, shouldReEncrypt: false }
    },
  }
}
const denied = async () => {
  throw Error('EACCES')
}
const restricted = () => ({
  platform: 'win32',
  dir: dir(),
  localDir: dir(),
  protection: account(),
  native: () => nativeCode('win32', 'python', denied),
})
test('blocked Windows first use gets a protected, pinned code but no access until a signed finite grant', async () => {
  const options = restricted()
  const result = await readDevice(options)
  assert.match(result.machine, /^OF(-[A-F0-9]{4}){7}$/)
  assert.equal(result.backup, true)
  assert.notEqual((await readDevice(restricted())).machine, result.machine)
  const local = join(options.localDir, 'device-v1.bin')
  assert.equal(readFileSync(local).includes(result.machine), false)
  const first = new ActivationStore(options.dir, key, result)
  assert.equal(first.status(now).issue, 'missing')
  assert.throws(() => first.install(grant(), now), /另一台/)
  assert.throws(() => first.install(independentTicket(result.machine), now), /无效/)
  assert.equal(existsSync(join(options.dir, 'activation.json')), false)
  const normal = { ...options, native: async () => machine }
  assert.deepEqual(await readDevice(normal), result)
  assert.ok(first.install(grant({}, result.machine), now).active)
  const next = new ActivationStore(options.dir, key, await readDevice(normal))
  assert.equal(next.status(now).backup, true)
  assert.ok(next.status(now).active)
  assert.equal(next.status(now + 600000).issue, 'expired')
  assert.ok(next.install(grant({ end: '2026-03-02' }, result.machine), now + 600000).active)
  const other = await readDevice({ ...normal, protection: account() })
  assert.equal(other.fault, 'W02')
  assert.equal(new ActivationStore(options.dir, key, other).status(now).active, false)
  assert.deepEqual(await readDevice(options), result)
})
test('a temporary read failure never rebinds or modifies an existing activation', async () => {
  const options = restricted()
  const first = new ActivationStore(options.dir, key, machine)
  first.install(grant(), now)
  const original = readFileSync(join(options.dir, 'activation.json'))
  const error = await readDevice(options)
  assert.equal(error.fault, 'W01')
  const locked = new ActivationStore(options.dir, key, error)
  assert.equal(locked.status(now).issue, 'device')
  assert.equal(locked.status(now).active, false)
  assert.equal(existsSync(join(options.localDir, 'device-v1.bin')), false)
  assert.deepEqual(readFileSync(join(options.dir, 'activation.json')), original)
  const recovered = await readDevice({ ...options, native: async () => machine })
  assert.ok(new ActivationStore(options.dir, key, recovered).status(now).active)
})
test('bad protected data, inaccessible directories and unavailable protection fail closed', async () => {
  const options = restricted()
  const local = join(options.localDir, 'device-v1.bin')
  const off = { isAsyncEncryptionAvailable: async () => false }
  assert.equal((await readDevice({ ...options, protection: off })).fault, 'W02')
  assert.equal(existsSync(local), false)
  writeFileSync(local, Buffer.from('damaged'))
  assert.equal((await readDevice(options)).fault, 'W02')
  assert.equal(readFileSync(local, 'utf8'), 'damaged')
  assert.equal((await readDevice({ ...options, localDir: local })).fault, 'W03')
  assert.equal((await readDevice({ ...options, platform: 'darwin' })).fault, 'M01')
  assert.deepEqual(await readDevice({ ...options, platform: 'darwin', native: async () => foreign }), {
    machine: foreign,
  })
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
