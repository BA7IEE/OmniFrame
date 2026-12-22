export type Activation = {
  machine: string
  backup: boolean
  fault?: 'W01' | 'W02' | 'W03' | 'M01'
  active: boolean
  validThrough: string
  recipient: string
  serial: string
  remaining: number
  issue: 'missing' | 'invalid' | 'expired' | 'clock' | 'machine' | 'device' | 'storage' | ''
  message: string
}

export type LicenseAPI = {
  license: () => Promise<Activation>
  recheckLicense: () => Promise<Activation>
  activate: (code: string) => Promise<Activation>
  copyMachine: () => Promise<void>
  copyWechat: () => Promise<void>
  licenseFile: () => Promise<string | null>
  licenseChanged: (fn: (value: Activation) => void) => () => void
}
export const dayMs = 86_400_000
const zone = 8 * 3_600_000
export function beijingDay(time: number) {
  return new Date(time + zone).toISOString().slice(0, 10)
}
export function midnightAfter(day: string) {
  if (!/^20\d\d-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(day)) return NaN
  const start = Date.parse(day + 'T00:00:00+08:00')
  return Number.isFinite(start) && beijingDay(start) === day ? start + dayMs : NaN
}
