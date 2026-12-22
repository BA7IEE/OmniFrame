import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api, Methods, Tick } from '../shared/types'

type MethodsMap = { [N in keyof Methods]: 1 }
const methods: MethodsMap = {
  workspace: 1,
  choose: 1,
  stopScan: 1,
  unstage: 1,
  import: 1,
  command: 1,
  remember: 1,
  preferences: 1,
  rename: 1,
  editSource: 1,
  remove: 1,
  mark: 1,
  check: 1,
  reveal: 1,
  relink: 1,
  step: 1,
  pin: 1,
  proxy: 1,
  stopProxy: 1,
  export: 1,
  showExport: 1,
  stopExport: 1,
  stats: 1,
  diagnose: 1,
}
const commands = Object.fromEntries(
  Object.keys(methods).map((name) => [
    name,
    (...args: unknown[]) => ipcRenderer.invoke('command', name, ...args),
  ]),
) as Methods
const api: Api = {
  ...commands,
  os: process.platform,
  license: () => ipcRenderer.invoke('activation', 'status'),
  recheckLicense: () => ipcRenderer.invoke('activation', 'recheck'),
  activate: (code) => ipcRenderer.invoke('activation', 'install', code),
  copyMachine: () => ipcRenderer.invoke('activation', 'copy'),
  copyWechat: () => ipcRenderer.invoke('activation', 'wechat'),
  licenseFile: () => ipcRenderer.invoke('activation', 'file'),
  licenseChanged(fn) {
    const handler = (_: unknown, value: Parameters<typeof fn>[0]) => fn(value)
    ipcRenderer.on('activation:update', handler)
    return () => ipcRenderer.removeListener('activation:update', handler)
  },
  flush: (id, view, pending) => ipcRenderer.sendSync('flush-workspace', id, view, pending),
  on(fn) {
    const handler = (_: unknown, message: Tick) => fn(message)
    ipcRenderer.on('tick', handler)
    return () => ipcRenderer.removeListener('tick', handler)
  },
}
contextBridge.exposeInMainWorld('omni', api)
window.addEventListener(
  'dragover',
  (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
  },
  true,
)
window.addEventListener(
  'drop',
  (e) => {
    e.preventDefault()
    if (!e.dataTransfer?.files.length) return
    const paths = Array.from(e.dataTransfer.files)
      .map((file) => webUtils.getPathForFile(file))
      .filter(Boolean)
    if (paths.length) ipcRenderer.send('drop', paths)
  },
  true,
)
