/**
 * Desktop contract on original, locally synthesized material. Both dev and
 * packaged tests go through the renderer, native IPC and actual detector.
 */
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, stat, rename, copyFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { start, output, delay } from './harness.mjs'

const python = resolve(process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python')
const src = join(output, 'generated')
const dest = join(output, 'exports')
const original = join(src, '01 行驶.mp4')
const parked = join(src, '子目录', '02 停车.mp4')
const sha = async (file) =>
  createHash('sha256')
    .update(await readFile(file))
    .digest('hex')
execFileSync(python, ['tests/fixtures.py', src], { stdio: 'inherit' })
const fp = await sha(original)
await mkdir(dest)
const first = await start({ size: [1280, 800] })
const { page, shot, state, picker, btn, check, finish, app } = first
page.setDefaultTimeout(15000)
const waitState = async (fn, label, timeout = 13000) => {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    const value = await state()
    if (fn(value)) return value
    if (value.sources.some((s) => s.status === 'failed'))
      throw Error(value.sources.find((s) => s.error)?.error || 'analysis failed')
    await delay(120)
  }
  throw Error('timeout: ' + label)
}
let fileId = '',
  projectId = ''
try {
  await shot('welcome')
  assert.equal((await state()).projects.length, 0)
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  if (process.env.OMNI_TEST_EXECUTABLE) assert.equal(await app.evaluate(({ app }) => app.isPackaged), true)
  assert.match(await page.evaluate(() => window.omni.diagnose()), /正常|通过|就绪|可用/)
  console.log('OK model, codec and process startup')
  await picker([src])
  await btn('选择文件夹').click()
  const dialog = page.getByRole('dialog', { name: '新建检索任务' })
  await dialog.waitFor()
  assert.match(await dialog.innerText(), /已选 2 份/)
  assert.match(await dialog.innerText(), /1 份不可选/)
  await dialog.getByRole('button', { name: '找人', exact: true }).click()
  await dialog.getByLabel('任务名称').fill('合成路口 A')
  await shot('selection')
  await btn('开始分析').click()
  await page.locator('.work').waitFor()
  await btn('暂停分析').click()
  const paused = await waitState(
    (w) => w.sources.length === 2 && w.sources.every((s) => s.status === 'paused' || s.status === 'done'),
    'pause',
  )
  assert.deepEqual(paused.projects[0].view.target, [1])
  assert.ok(paused.sources.some((s) => s.status === 'paused'))
  await page.locator('aside').getByRole('button', { name: '继续分析', exact: true }).click()
  const analysed = await waitState((w) => w.sources.every((s) => s.status === 'done'), 'analysis', 180000)
  projectId = analysed.current
  const moving = analysed.sources.find((s) => s.name.startsWith('01'))
  fileId = moving.id
  assert.equal(moving.sha, fp)
  assert.deepEqual(
    analysed.sources.map((s) => s.processed),
    [60, 60],
  )
  assert.equal(analysed.hits.length, 1)
  const hit = analysed.hits[0]
  assert.equal(hit.source, fileId)
  assert.ok(hit.labels.includes(3))
  assert.equal(await page.locator('.capture-body').count(), 0)
  console.log('OK folder import, excluded invalid file, paused/resumed. Moving car only')
  await btn('找车').click()
  const card = page.locator('.capture-body')
  await card.waitFor()
  assert.equal(await card.count(), 1)
  const filter = page.locator('.target-line button[title^="筛选与排序"]')
  const filterDialog = page.getByRole('dialog', { name: '筛选与排序' })
  for (const [direction, count] of [
    ['left', 0],
    ['right', 1],
  ]) {
    await filter.click()
    await filterDialog.getByLabel('移动方向').selectOption(direction)
    assert.match(await filterDialog.innerText(), new RegExp('当前符合 ' + count + ' 条'))
    await btn('应用筛选').click()
    await filterDialog.waitFor({ state: 'detached' })
    assert.equal(await card.count(), count)
  }
  await page.locator('.active-filters').getByRole('button', { name: '向右' }).click()
  console.log('OK direction filters and clearing one condition')
  await card.click()
  await page.waitForFunction(() => document.querySelector('video')?.paused === false)
  await page.keyboard.press('Enter')
  await page.waitForFunction((t) => {
    const v = document.querySelector('video')
    return v.readyState >= 2 && v.paused && !v.seeking && Math.abs(v.currentTime - t) < 0.003
  }, hit.shot)
  await shot('review')
  await page.locator('.player-picture .box-outline').waitFor()
  await page.keyboard.press('h')
  await page.locator('.player-picture .box-outline').waitFor({ state: 'detached' })
  await page.keyboard.press('h')
  await page.locator('.player-picture .box-outline').waitFor()
  assert.deepEqual(await check(), [])
  await page.keyboard.press('g')
  const jump = page.getByRole('dialog', { name: '跳转到片内位置' })
  await jump.locator('input').fill('00:00:02.000')
  await btn('跳转').click()
  const at = async (t) =>
    page.waitForFunction((t) => {
      const v = document.querySelector('video')
      return !v.seeking && Math.abs(v.currentTime - t) < 0.002
    }, t)
  await at(2)
  await page.keyboard.press('ArrowRight')
  await at(2.123)
  await page.keyboard.press('ArrowLeft')
  await at(2)
  await page.keyboard.press('g')
  await jump.locator('input').fill('3.123')
  await page.evaluate(() => {
    window.capturedTime = null
    document.querySelector('video').requestVideoFrameCallback((_, frame) => {
      window.capturedTime = frame.mediaTime
    })
  })
  await btn('跳转').click()
  await page.waitForFunction(() => window.capturedTime != null)
  assert.ok(
    Math.abs((await page.evaluate(() => window.capturedTime)) - 3.1232) < 0.00005,
    'jump must show the correct sub-millisecond frame',
  )
  await page.keyboard.press('s')
  await page.keyboard.press('v')
  await waitState((w) => w.hits[0]?.star && w.hits[0]?.review === 'seen', 'review status')
  const note = '=1+1，复查备注 "合成红车"'
  await page.getByLabel('复查备注').fill(note)
  await page.getByLabel('复查备注').blur()
  await waitState((w) => w.hits[0].note === note, 'note')
  await page.keyboard.press('x')
  await waitState((w) => w.hits[0].dismissed, 'dismiss')
  await btn('撤销').click()
  await waitState((w) => !w.hits[0].dismissed, 'undo')
  await picker([dest])
  await btn('导出这一条').click()
  await page.getByRole('checkbox', { name: /按原片分辨率/ }).check()
  await page.getByRole('checkbox', { name: /视频片段/ }).check()
  await shot('export')
  await btn('选择位置并导出').click()
  await btn('打开文件夹').waitFor({ timeout: 60000 })
  const folders = await readdir(dest)
  assert.equal(folders.length, 1)
  const delivery = join(dest, folders[0])
  const csv = await readFile(join(delivery, '复查清单.csv'), 'utf8')
  const reportPath = join(delivery, '复查图册.html')
  const html = await readFile(reportPath, 'utf8')
  assert.ok(html.includes('合成红车') && !html.includes(src) && !html.includes('<script'))
  const notes = await readFile(join(delivery, '说明.txt'), 'utf8')
  assert.ok(notes.includes('01 行驶') && !notes.includes('02 停车'))
  const overview = await app.evaluate(async ({ BrowserWindow }, path) => {
    const browser = new BrowserWindow({
      show: false,
      webPreferences: {
        partition: 'review-test',
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
      },
    })
    try {
      await browser.loadFile(path)
      return await browser.webContents.executeJavaScript(`(async()=>{
        const img=document.querySelector('.shot img')
        await img.decode()
        const box=document.querySelector('.shot i')
        const visible=getComputedStyle(box).display!=='none'
        document.querySelector('#boxes').click()
        return [img.naturalWidth,img.naturalHeight,visible,getComputedStyle(box).display==='none',document.querySelectorAll('a[href$=".mp4"]').length]
      })()`)
    } finally {
      browser.destroy()
    }
  }, reportPath)
  assert.deepEqual(overview, [640, 360, true, true, 1])
  assert.equal(csv.charCodeAt(0), 0xfeff)
  assert.ok(csv.includes(fp) && csv.includes("'=1+1") && !csv.includes(src))
  const pic = (await readdir(join(delivery, '抓拍'))).find((n) => n.endsWith('.jpg'))
  const clip = (await readdir(join(delivery, '片段'))).find((n) => n.endsWith('.mp4'))
  assert.ok(pic && clip)
  assert.ok((await stat(join(delivery, '抓拍', pic))).size > 1000)
  execFileSync(python, [
    '-c',
    'import av,sys; c=av.open(sys.argv[1]); assert len(list(c.decode(video=0)))>=45; c.close()',
    join(delivery, '片段', clip),
  ])
  assert.equal(await sha(original), fp)
  console.log('OK jump, irregular timeline, keyboard, mark, undo, CSV, JPEG and playable MP4')
  await page.keyboard.press('0')
  await page.keyboard.press('c')
  await waitState((w) => w.hits.length === 2 && w.hits.some((h) => h.manual && h.star), 'pin')
  const visibleIds = async () => {
    await card.nth(1).waitFor()
    return page.locator('.capture').evaluateAll((cards) => cards.map((c) => c.dataset.hit))
  }
  const originalIds = await visibleIds()
  const order = filterDialog.getByLabel('排列顺序')
  await filter.click()
  await order.selectOption('reverse')
  await btn('应用筛选').click()
  const reversed = originalIds.toReversed()
  assert.deepEqual(await visibleIds(), reversed)
  await btn('找人').click()
  await btn('清除筛选').click()
  assert.deepEqual(await visibleIds(), reversed)

  // Only the automatic capture has this note, so neither condition alone gives an empty list.
  await btn('其他复查状态').click()
  await btn('手动记录').click()
  await filter.click()
  await order.selectOption('clock')
  await filterDialog.getByPlaceholder('例如 北门、红色雨衣').fill('合成红车')
  await btn('应用筛选').click()
  await btn('清除筛选').click()
  assert.deepEqual(await visibleIds(), originalIds)
  await filter.click()
  assert.equal(await order.inputValue(), 'clock')
  await btn('全部重置').click()
  await filter.click()
  assert.equal(await order.inputValue(), 'source')
  await btn('取消').click()
  assert.deepEqual((await state()).hits.map((h) => h.id).sort(), originalIds.toSorted())
  assert.equal(await sha(original), fp)
  console.log('OK clear single and combined filters, preserve ordering, reset all')
  await page.keyboard.press('2')
  await waitState(
    (w) => w.projects[0].view.target.includes(3) && !w.projects[0].view.selected,
    'remember target and clear out-of-scope selection',
  )
  await btn('批量选择').click()
  await btn('全选').click()
  await page.locator('.selection').getByRole('button', { name: '标为待核实' }).click()
  const revised = await waitState(
    (w) => w.hits.find((h) => h.id === hit.id).review === 'check',
    'bulk status',
  )
  assert.equal(revised.hits.find((h) => h.manual).review, 'seen')
  assert.ok(revised.sources.every((s) => s.status === 'done'))
  assert.deepEqual(await check(), [])
  console.log('OK manual capture, batch review scoped to filtered results')
  await page.locator('.capture-body').first().click()
  await page.keyboard.press('Enter')
  await btn('修正目标类别').click()
  const typeDialog = page.getByRole('dialog', { name: '修正目标类别' })
  await typeDialog.getByRole('button', { name: '卡车', exact: true }).click()
  await btn('确认修改').click()
  await waitState((w) => w.hits[0].original?.includes(3) && w.hits[0].labels.includes(8), 'manual category')
  await btn('修正目标类别').click()
  await btn('恢复原类别').click()
  await waitState((w) => !w.hits[0].original && w.hits[0].labels.length === 1, 'restore category')
  await page.getByLabel('复查备注').fill('合成红车，关窗前的最后一次修改')
} catch (e) {
  console.error('Window state', (await first.text()).slice(-500))
  await shot('failure').catch(() => {})
  throw e
} finally {
  await finish()
}

const second = await start({ size: [1000, 660] })
second.page.setDefaultTimeout(16000)
try {
  const current = await second.state()
  assert.equal(current.current, projectId)
  assert.equal(current.hits.length, 2)
  assert.equal(current.hits.find((h) => !h.manual).note, '合成红车，关窗前的最后一次修改')
  assert.ok(current.projects[0].view.target.includes(3))
  await second.shot('restored')
  assert.deepEqual(await second.check(), [])
  const relocated = join(output, '新位置.mp4')
  await rename(original, relocated)
  const isThere = () => second.page.evaluate((id) => window.omni.check(id), fileId)
  assert.equal(await isThere(), false)
  await second.picker([parked])
  const relink = () => second.page.evaluate((id) => window.omni.relink(id), fileId)
  await assert.rejects(relink)
  await second.picker([relocated])
  assert.equal((await relink()).sha, fp)
  assert.equal(await isThere(), true)

  // An empty review list can still contain captures in the dismissed view.
  await second.page.locator('.target-line').getByRole('button', { name: '全部' }).click()
  await second.btn('批量选择').click()
  await second.btn('全选').click()
  await second.btn('排除').click()
  const allDismissed = second.page.getByRole('heading', { name: '抓拍均已排除' })
  await allDismissed.waitFor()
  await second.page.locator('.target-line button[title^="筛选与排序"]').click()
  await second.page.getByLabel('排列顺序').selectOption('reverse')
  await second.btn('应用筛选').click()
  await second.btn('找车').click()
  await second.btn('清除筛选').click()
  await allDismissed.waitFor()
  await second.btn('查看已排除').click()
  await second.page.locator('.active-filters').getByRole('button', { name: '倒序' }).waitFor()
  const dismissed = second.page.locator('.capture')
  await dismissed.nth(1).waitFor()
  assert.deepEqual(
    await dismissed.evaluateAll((cards) => cards.map((c) => c.dataset.hit).sort()),
    current.hits.map((h) => h.id).sort(),
  )
  assert.deepEqual(
    (await second.state()).hits,
    current.hits.map((h) => ({ ...h, dismissed: true })),
  )
  await second.page.locator('.tab-line').getByRole('button', { name: '全部' }).click()
  console.log('OK all captures dismissed, clear filters and inspect without restoring')

  await second.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1 })
  })
  // Leave only the parked car, with no captures to recover.
  await second.page.locator('.file-row').first().getByRole('button', { name: '录像操作' }).click()
  await second.btn('移除记录').click()
  await second.page.getByText('在已分析范围内未检出移动人车').waitFor()
  await second.btn('找人').click()
  assert.equal((await second.state()).hits.length, 0)
  assert.equal(await second.btn('清除筛选').count(), 0)
  await second.btn('回看原片').waitFor()
  assert.ok(await second.page.evaluate((id) => window.omni.remove(id), projectId))
  assert.equal((await second.state()).projects.length, 0)
  assert.equal(await sha(relocated), fp)
  console.log('OK restart, narrow layout, wrong-file rejection, relink and removal preserving the original')
} finally {
  await second.finish()
}
console.log('Desktop validation complete')
