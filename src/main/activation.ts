/** Offline validation. No signing material or runtime key selectors are shipped. */
import { createHash, createPublicKey, randomUUID, verify, type KeyObject } from 'node:crypto'
import { readFileSync, statSync, writeFileSync, renameSync, unlinkSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { dayMs, beijingDay, midnightAfter, type Activation } from '../shared/activation'

const skew = 5 * 60 * 1000
const take = (value: string, n: number) =>
  createHash('sha256').update(value).digest('hex').slice(0, n).toUpperCase()
export function machineFromId(platform: string, raw: string) {
  const value = raw.trim().replace(/-/g, '').toUpperCase()
  if (!/^[0-9A-F]{32}$/.test(value) || /^([0F])\1+$/.test(value)) return ''
  const data = take('OmniFrame/device/v1/' + platform + '/' + value, 24)
  return 'OF-' + data.match(/.{4}/g)!.join('-') + '-' + take('OF/' + data, 4)
}
export function machineCode() {
  const run = (path: string, args: string[]) =>
    execFileSync(path, args, { encoding: 'utf8', windowsHide: true, timeout: 4500, maxBuffer: 1024 * 1024 })
  try {
    if (process.platform === 'darwin') {
      const raw = run('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'])
      return machineFromId('mac', raw.match(/"IOPlatformUUID"\s*=\s*"([0-9a-f-]+)"/i)?.[1] || '')
    }
    if (process.platform === 'win32') {
      const reg = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe')
      const raw = run(reg, [
        'query',
        'HKLM\\SOFTWARE\\Microsoft\\Cryptography',
        '/v',
        'MachineGuid',
        '/reg:64',
      ])
      return machineFromId('win', raw.match(/MachineGuid\s+REG_SZ\s+\{?([0-9a-f-]+)\}?/i)?.[1] || '')
    }
  } catch {
    /* a transient OS error should not change the customer's machine code */
  }
  return ''
}

export function verificationKey(spki: string) {
  const key = createPublicKey({ key: Buffer.from(spki, 'base64'), type: 'spki', format: 'der' })
  if (key.asymmetricKeyType !== 'ed25519') throw Error('授权组件不完整')
  return key
}
type Grant = { machine: string; issued: number; validThrough: string; recipient: string; serial: string }
type Issue = Activation['issue']
type Decoded = { code: string; grant: Grant; end: number }
const errors: Record<Issue, string> = {
  missing: '首次使用需要本机注册码。',
  invalid: '注册码无效。请确认复制完整，或重新导入授权文件。',
  expired: '授权已到期。续期后可继续使用本机的任务和标注。',
  clock: '系统时间异常。请校准电脑的日期和时间后再试。',
  machine: '注册码属于另一台电脑。请用这里显示的机器码申请授权。',
  device: '暂时读不到这台电脑的机器标识。请重启软件，或联系管理员检查系统权限。',
  storage: '授权记录无法读写。请检查本机可用空间和用户目录的写入权限。',
  '': '',
}
function decode(input: unknown, key: KeyObject): Decoded | undefined {
  if (typeof input !== 'string' || input.length > 4096) return
  const code = input.replace(/\s/g, '')
  const parts = /^OF1\.([a-zA-Z0-9_-]{20,1200})\.([a-zA-Z0-9_-]{86})$/.exec(code)
  if (!parts) return
  try {
    const body = Buffer.from(parts[1], 'base64url'),
      signature = Buffer.from(parts[2], 'base64url')
    if (
      body.toString('base64url') !== parts[1] ||
      signature.toString('base64url') !== parts[2] ||
      !verify(null, Buffer.from('OF1.' + parts[1]), key, signature)
    )
      return
    const data = JSON.parse(body.toString('utf8'))
    if (!Array.isArray(data) || data.length !== 6 || data[0] !== 'OmniFrame') return
    const [, machine, issued, validThrough, recipient, serial] = data
    if (
      typeof machine !== 'string' ||
      !/^OF(-[A-F0-9]{4}){7}$/.test(machine) ||
      !Number.isSafeInteger(issued) ||
      issued < Date.UTC(2020, 0, 1) ||
      typeof validThrough !== 'string' ||
      typeof recipient !== 'string' ||
      !recipient.trim() ||
      recipient.length > 64 ||
      /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(recipient) ||
      typeof serial !== 'string' ||
      !/^[0-9A-F]{12}$/.test(serial)
    )
      return
    const end = midnightAfter(validThrough)
    if (!Number.isFinite(end) || end <= issued) return
    return { code, grant: { machine, issued, validThrough, recipient, serial }, end }
  } catch {
    return
  }
}

/** A small, separate record lets a renewal work even before opening the media database. */
export class ActivationStore {
  private current?: Decoded
  private record: string
  private high = 0
  private saved = 0
  private loadError: Issue = 'missing'
  constructor(
    private dir: string,
    private key: KeyObject,
    public machine = machineCode(),
  ) {
    this.record = join(dir, 'activation.json')
    try {
      if (statSync(this.record).size > 8192) {
        this.loadError = 'invalid'
        return
      }
      const saved = JSON.parse(readFileSync(this.record, 'utf8'))
      this.current = decode(saved.code, key)
      this.loadError = 'invalid'
      if (
        this.current &&
        this.current.grant.machine === this.machine &&
        Number.isSafeInteger(saved.lastSeen) &&
        saved.lastSeen > 0 &&
        saved.lastSeen <= this.current.end
      )
        this.saved = this.high = saved.lastSeen
    } catch (e: any) {
      this.loadError = e?.code === 'ENOENT' ? 'missing' : e instanceof SyntaxError ? 'invalid' : 'storage'
    }
  }
  private save(value: Decoded, observed: number) {
    const file = this.record + '.' + randomUUID() + '.tmp'
    try {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 })
      writeFileSync(file, JSON.stringify({ code: value.code, lastSeen: observed }), {
        mode: 0o600,
        flag: 'wx',
        flush: true,
      })
      renameSync(file, this.record)
      this.current = value
      this.high = this.saved = observed
      this.loadError = ''
    } catch {
      try {
        unlinkSync(file)
      } catch {
        /* temporary file might never have been created */
      }
      throw Error(errors.storage)
    }
  }
  private describe(current: Decoded | undefined, now: number, last: number, absent: Issue): Activation {
    const { grant, end } = current || {}
    const issue: Issue = !this.machine
      ? 'device'
      : !grant || !end
        ? absent
        : grant.machine !== this.machine
          ? 'machine'
          : last >= end
            ? 'expired'
            : now + skew < Math.max(grant.issued, last)
              ? 'clock'
              : now >= end
                ? 'expired'
                : ''
    const matches = !!grant && this.machine === grant.machine
    const validThrough = matches ? grant.validThrough : ''
    return {
      active: !issue,
      machine: this.machine,
      issue,
      message: errors[issue],
      validThrough,
      serial: matches ? grant.serial : '',
      recipient: matches ? grant.recipient : '',
      remaining: issue ? 0 : Math.round((end! - midnightAfter(beijingDay(now))) / dayMs) + 1,
    }
  }
  status(now = Date.now()): Activation {
    const s = this.describe(this.current, now, this.high, this.loadError)
    if (s.issue === 'expired' && this.current && this.high < this.current.end) {
      try {
        this.save(this.current, this.current.end)
      } catch {
        return { ...s, issue: 'storage', message: errors.storage }
      }
    }
    if (s.active && this.current) {
      this.high = Math.max(now, this.high)
      if (this.high - this.saved >= 5 * 60 * 1000) {
        try {
          this.save(this.current, this.high)
        } catch {
          return { ...s, active: false, issue: 'storage', message: errors.storage }
        }
      }
    }
    return s
  }
  install(input: unknown, now = Date.now()): Activation {
    const value = decode(input, this.key)
    const status = this.describe(value, now, this.high, 'invalid')
    if (!status.active || !value) throw Error(status.message)
    if (this.current?.code === value.code) {
      this.save(value, Math.max(this.high, now))
      return status
    }
    if (
      this.current?.grant.machine === this.machine &&
      this.current.end >= value.end &&
      this.current.end > now
    )
      throw Error('新注册码未延长有效期，原授权保持不变。请核对到期日。')
    this.save(value, Math.max(this.high, now))
    return status
  }
}
