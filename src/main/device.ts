import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SafeStorage } from 'electron'
import type { Activation } from '../shared/activation'

const take = (value: string, n: number) =>
  createHash('sha256').update(value).digest('hex').slice(0, n).toUpperCase()

// The v1 input, platform labels and check digits must stay compatible with issued codes.
export function machineFromId(platform: string, raw: string) {
  const value = raw.trim().replace(/-/g, '').toUpperCase()
  if (!/^[0-9A-F]{32}$/.test(value) || /^([0F])\1+$/.test(value)) return ''
  const data = take('OmniFrame/device/v1/' + platform + '/' + value, 24)
  return 'OF-' + data.match(/.{4}/g)!.join('-') + '-' + take('OF/' + data, 4)
}

type Reader = (file: string, args: string[]) => Promise<string>
const run: Reader = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', windowsHide: true, timeout: 2500, maxBuffer: 1024 * 1024 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    )
  })

// Use the runtime already shipped for analysis. Request only permission to query
// the value, without invoking the shell or depending on localized command output.
const query = String.raw`import winreg
with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Cryptography", 0,
                    winreg.KEY_QUERY_VALUE | winreg.KEY_WOW64_64KEY) as key:
    value, kind = winreg.QueryValueEx(key, "MachineGuid")
    if kind in (winreg.REG_SZ, winreg.REG_EXPAND_SZ):
        print(value.strip())`

function windowsCode(text: string) {
  const id = text.trim().replace(/^\{\s*(.*?)\s*\}$/, '$1')
  return machineFromId('win', id)
}

export async function nativeCode(platform: string, python: string, execute: Reader = run) {
  if (platform === 'darwin') {
    const raw = await execute('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']).catch(() => '')
    return machineFromId('mac', raw.match(/"IOPlatformUUID"\s*=\s*"([0-9a-f-]+)"/i)?.[1] || '')
  }
  if (platform !== 'win32') return ''
  const direct = await execute(python, ['-I', '-S', '-B', '-c', query]).catch(() => '')
  const code = windowsCode(direct)
  if (code) return code
  // Preserve the 0.2.0 reader if the bundled runtime cannot start.
  const reg = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe')
  const raw = await execute(reg, [
    'query',
    'HKLM\\SOFTWARE\\Microsoft\\Cryptography',
    '/v',
    'MachineGuid',
    '/reg:64',
  ]).catch(() => '')
  const line = raw.replace(/\0/g, '').match(/^\s*MachineGuid\s+REG_(?:EXPAND_)?SZ\s+([^\r\n]+)$/im)
  return windowsCode(line?.[1] || '')
}

type Protection = Pick<
  SafeStorage,
  'isAsyncEncryptionAvailable' | 'encryptStringAsync' | 'decryptStringAsync'
>
export type Device = {
  machine: string
  backup?: boolean
  fault?: Activation['fault']
}
type Options = {
  platform: string
  dir: string
  localDir: string
  protection: Protection
  native: () => Promise<string>
}
const protectedError: Device = { machine: '', fault: 'W02' }
const diskError: Device = { machine: '', fault: 'W03' }
const prefix = 'OmniFrame/win-local/v1/'
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

async function seal(value: string, protection: Protection) {
  const data = await protection.encryptStringAsync(value)
  if ((await protection.decryptStringAsync(data)).result !== value) throw Error('Protection unavailable')
  return data
}

// Never leave a partial seed in place if the volume fills during the first write.
// The application owns a single-instance lock for the lifetime of this profile.
function persist(file: string, bytes: Buffer, previous?: Buffer) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(tmp, bytes, { flag: 'wx', mode: 0o600, flush: true })
    if (previous ? !readFileSync(file).equals(previous) : statSync(file, { throwIfNoEntry: false }))
      throw Error('Device file changed')
    renameSync(tmp, file)
  } catch (error) {
    try {
      unlinkSync(tmp)
    } catch {
      /* no partial file */
    }
    throw error
  }
}

// Only create a new identity on a fresh Windows profile. A later change in
// registry access must never rotate a code already sent for activation.
export async function readDevice({ platform, dir, localDir, protection, native }: Options): Promise<Device> {
  if (platform !== 'win32') {
    const machine = await native()
    return machine ? { machine } : { machine: '', fault: 'M01' }
  }
  const file = join(localDir, 'device-v1.bin')
  let data: Buffer | undefined
  try {
    const info = statSync(file, { throwIfNoEntry: false })
    if (info) {
      if (!info.isFile() || info.size < 1 || info.size > 4096) return protectedError
      data = readFileSync(file)
    }
  } catch {
    return diskError
  }
  if (!data) {
    const machine = await native()
    if (machine) return { machine }
    try {
      if (statSync(join(dir, 'activation.json'), { throwIfNoEntry: false }))
        return { machine: '', fault: 'W01' }
    } catch {
      return diskError
    }
  }
  try {
    if (!(await protection.isAsyncEncryptionAvailable())) return protectedError
    if (!data) {
      const encrypted = await seal(prefix + randomUUID(), protection)
      try {
        mkdirSync(localDir, { recursive: true, mode: 0o700 })
        persist(file, encrypted)
        data = readFileSync(file)
        if (!data.equals(encrypted)) return diskError
      } catch {
        return diskError
      }
    }
    const { result, shouldReEncrypt } = await protection.decryptStringAsync(data)
    const seed = result.slice(prefix.length)
    if (!result.startsWith(prefix) || !uuid.test(seed)) return protectedError
    if (shouldReEncrypt) {
      try {
        persist(file, await seal(result, protection), data)
      } catch {
        // Keep a readable original if a system key rotation cannot be saved yet.
      }
    }
    return { machine: machineFromId('win-local', seed), backup: true }
  } catch {
    return protectedError
  }
}
