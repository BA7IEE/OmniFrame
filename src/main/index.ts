import {
  app,
  BrowserWindow,
  Menu,
  ipcMain,
  protocol,
  session,
  nativeTheme,
  dialog,
  type MenuItemConstructorOptions,
} from 'electron'
import { join } from 'node:path'
import { serve } from './protocol'
import { Service } from './service'
import type { Tick } from '../shared/types'
import { simpleError } from './files'

const mac = process.platform === 'darwin'
app.setName('万帧 OmniFrame')
app.setAppUserModelId('cn.omniframe.desktop')
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
app.commandLine.appendSwitch('no-pings')
app.commandLine.appendSwitch('disable-http-cache')
protocol.registerSchemesAsPrivileged([
  { scheme: 'omni', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
])
let window: BrowserWindow | undefined
let core: Service | undefined
let quitting = false
function notify(tick: Tick) {
  if (window && !window.isDestroyed()) window.webContents.send('tick', tick)
}
function installMenu() {
  const send = (key: string) => () => notify({ type: 'shortcut', key })
  const template: MenuItemConstructorOptions[] = [
    ...(mac
      ? [
          {
            label: app.name,
            submenu: [
              { label: '关于万帧', click: send('about') },
              { type: 'separator' },
              { label: '设置…', accelerator: 'CmdOrCtrl+,', click: send('settings') },
              { type: 'separator' },
              { label: '隐藏万帧', role: 'hide' },
              { label: '隐藏其他应用', role: 'hideOthers' },
              { label: '显示全部', role: 'unhide' },
              { type: 'separator' },
              { label: '退出万帧', role: 'quit' },
            ],
          } as MenuItemConstructorOptions,
        ]
      : []),
    {
      label: '文件',
      submenu: [
        { label: '新建任务', accelerator: 'CmdOrCtrl+N', click: send('new') },
        { label: '导入录像…', accelerator: 'CmdOrCtrl+O', click: send('files') },
        { label: '导入文件夹…', accelerator: 'CmdOrCtrl+Shift+O', click: send('folder') },
        { label: '任务列表', accelerator: 'CmdOrCtrl+P', click: send('library') },
        { type: 'separator' },
        { label: '导出…', accelerator: 'CmdOrCtrl+E', click: send('export') },
        { type: 'separator' },
        { label: '关闭窗口', role: 'close' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { label: '撤销', role: 'undo' },
        { label: '重做', role: 'redo' },
        { type: 'separator' },
        { label: '剪切', role: 'cut' },
        { label: '复制', role: 'copy' },
        { label: '粘贴', role: 'paste' },
        { label: '全选', role: 'selectAll' },
      ],
    },
    {
      label: '显示',
      submenu: [
        { label: '显示或隐藏录像栏', accelerator: 'CmdOrCtrl+B', click: send('sidebar') },
        { label: '放大界面', role: 'zoomIn' },
        { label: '缩小界面', role: 'zoomOut' },
        { label: '实际大小', role: 'resetZoom' },
        { type: 'separator' },
        { label: '全屏', role: 'togglefullscreen' },
      ],
    },
    { label: '帮助', submenu: [{ label: '快捷键和使用说明', accelerator: 'F1', click: send('help') }] },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
async function createWindow() {
  nativeTheme.themeSource = core?.db.prefs.theme ?? 'dark'
  const win = new BrowserWindow({
    title: app.name,
    width: 1480,
    height: 930,
    minWidth: 1000,
    minHeight: 660,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#10151e' : '#f2f4f7',
    titleBarStyle: mac ? 'hiddenInset' : 'default',
    ...(mac ? { trafficLightPosition: { x: 18, y: 21 } } : {}),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
      backgroundThrottling: true,
    },
  })
  window = win
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('will-attach-webview', (e) => e.preventDefault())
  win.webContents.on('render-process-gone', (_e, d) => {
    if (!quitting && d.reason !== 'clean-exit') {
      dialog
        .showMessageBox(win, {
          type: 'error',
          message: '界面已意外关闭，分析进度已保存在本机。',
          buttons: ['重新打开', '退出'],
        })
        .then((r) => (r.response === 0 ? win.reload() : app.quit()))
    }
  })
  win.on('enter-full-screen', () => notify({ type: 'shortcut', key: 'enterFull' }))
  win.on('leave-full-screen', () => notify({ type: 'shortcut', key: 'leaveFull' }))
  win.once('ready-to-show', () => {
    win.show()
  })
  win.on('close', (event) => {
    if (quitting) return
    if (core?.export.controller) {
      const answer = dialog.showMessageBoxSync(win, {
        type: 'warning',
        message: '还有资料在导出',
        detail: '现在退出会中断导出，已经保存的文件会保留。',
        buttons: ['继续导出', '中止并退出'],
        cancelId: 0,
        noLink: true,
      })
      if (answer === 0) {
        event.preventDefault()
        return
      }
    }
    quitting = true
  })
  win.on('closed', () => {
    window = undefined
  })
  await win.loadURL('omni://desk/')
}
function trusted(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) {
  return (
    !!window &&
    window.webContents === event.sender &&
    event.senderFrame === event.sender.mainFrame &&
    event.senderFrame?.url === 'omni://desk/'
  )
}
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (window) {
      if (window.isMinimized()) window.restore()
      window.focus()
    }
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => {
    quitting = true
    core?.close()
  })
  app
    .whenReady()
    .then(async () => {
      core = new Service(() => window!, notify)
      serve(session.defaultSession, core.db, (id) => core?.thumbnail(id))
      installMenu()
      // Only used at window teardown. A queued invoke can lose the final
      // note or seek when the renderer exits immediately afterwards.
      ipcMain.on('flush-workspace', (event, id, view, pending) => {
        try {
          event.returnValue = !!(trusted(event) && core?.flush(id, view, pending))
        } catch {
          event.returnValue = false
        }
      })
      ipcMain.handle('command', async (event, name: string, ...args: unknown[]) => {
        if (!trusted(event) || !core || !Object.hasOwn(core.methods, name)) throw Error('无法执行此操作')
        try {
          const result = await (
            core.methods[name as keyof typeof core.methods] as (...params: unknown[]) => Promise<unknown>
          )(...args)
          if (name === 'preferences') nativeTheme.themeSource = core.db.prefs.theme
          return result
        } catch (e) {
          throw Error(simpleError(e))
        }
      })
      ipcMain.on('drop', (event, paths: unknown) => {
        if (trusted(event) && Array.isArray(paths) && paths.every((p) => typeof p === 'string'))
          void core?.dropped(paths)
      })
      await createWindow()
    })
    .catch((e) => {
      dialog.showErrorBox('万帧未能启动', simpleError(e))
      app.quit()
    })
}
