/**
 * Import complete public recordings into the shipped UI. No local media fallback.
 * Check positions picked by eye, covering moving vehicles, pedestrians, and a
 * bicycle. These checkpoints are smoke tests, not an accuracy benchmark.
 */
import { start, output, delay } from './harness.mjs'
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'

const street = process.argv.includes('--street')
const db = JSON.parse(await readFile('tests/recordings.json', 'utf8')).filter(
  (x) => x.set === (street ? 'street' : 'core'),
)
const files = db.map((x) => [x.name, x.frames, x.sha256])
const folder = resolve('build', db[0].dir)
const checkpoints = street
  ? [
      [
        [1, 22, 0.5, 0.6],
        [1, 33, 0.35, 0.44],
      ],
      [
        [8, 4.4, 0.57, 0.64],
        [6, 17, 0.45, 0.58],
        [1, 26, 0.6, 0.8],
      ],
      [[4, 5.2, 0.56, 0.59]],
    ]
  : [
      [
        [3, 6.96, 0.45, 0.27],
        [3, 16.96, 0.21, 0.68],
        [3, 16.96, 0.5, 0.47],
        [3, 26.96, 0.28, 0.73],
      ],
      [[1, 7.4, 0.57, 0.64]],
      [
        [1, 4, 0.63, 0.4],
        [1, 16, 0.33, 0.65],
        [1, 16, 0.5, 0.65],
      ],
      [
        [1, 5, 0.87, 0.43],
        [3, 17, 0.21, 0.46],
        [2, 27, 0.78, 0.13],
        [3, 47, 0.23, 0.34],
      ],
    ]
const empty = street ? [[], [], []] : [[1, 11, 22], [2], [10, 24], [12, 22, 51]]
const sha = async (f) =>
  createHash('sha256')
    .update(await readFile(f))
    .digest('hex')
const paths = files.map(([name]) => join(folder, name))
for (const [i, [name, , expected]] of files.entries()) {
  assert.equal(await sha(paths[i]), expected, 'Public input changed: ' + name)
}
const { page, state, btn, picker, shot, check, finish } = await start({ size: [1380, 840] })
page.setDefaultTimeout(18000)
const started = Date.now()
const seconds = () => Math.round((Date.now() - started) / 100) / 10
let previous = '',
  tick = 0
const report = []
const seen = new Set()
// The application deletes its detection journal at completion. Retain a
// numeric-only copy in memory for debugging a failed public street test.
let trace = ''
const shibuya = 'b002bee56f416eddcc4dc3fb78079fe1ef4b13d47bf925930ee20a22a7487cde'
async function captureTrace(s) {
  if (!street || s?.sha !== shibuya || s.at < 46 || s.at > 53 || trace || files[0][2] !== shibuya) return
  const file = join(output, 'profile', 'OmniFrame', 'media', s.id, 'observations.ndjson')
  const str = await readFile(file, 'utf8').catch(() => '')
  if (!str) return
  const lines = []
  for (const data of str.split('\n').slice(0, -1)) {
    const [i, t, boxes] = JSON.parse(data)
    if (
      !Number.isInteger(i) ||
      !Number.isFinite(t) ||
      !Array.isArray(boxes) ||
      !boxes.every((b) => Array.isArray(b) && b.length === 7 && b.every(Number.isFinite))
    )
      throw Error('Invalid numeric observations')
    lines.push(JSON.stringify([i, t, boxes]))
    if (t === 33)
      console.log(
        'Crowd observation at 33 s',
        boxes.filter(
          ([k, p, l, u, r, b]) =>
            k === 1 &&
            p >= 0.18 &&
            Math.abs((l + r) / 2 - 0.35) < 0.116 &&
            Math.abs((u + b) / 2 - 0.44) < 0.19,
        ),
      )
  }
  trace = lines.join('\n') + '\n'
}
try {
  assert.equal((await state()).projects.length, 0)
  await picker(paths)
  await btn('选择录像').click()
  const dg = page.getByRole('dialog', { name: '新建检索任务' })
  await dg.waitFor()
  assert.ok((await dg.innerText()).includes('已选 ' + files.length + ' 份'))
  await dg.getByLabel('任务名称').fill('公开实拍样片')
  for (const entry of db) {
    if (entry.turn) {
      for (let i = 0; i < entry.turn; i += 90) await btn('顺时针旋转 ' + entry.name).click()
      const preview = dg.locator('.draft-row').filter({ hasText: entry.name })
      assert.match(await preview.innerText(), /240 × 320/)
      await page.waitForFunction(() =>
        Array.from(document.querySelectorAll('.draft-picture img')).every((n) => n.naturalWidth > 0),
      )
    }
  }
  await btn('开始分析').click()
  await page.locator('.work').waitFor()
  for (;;) {
    const data = await state()
    assert.equal(data.sources.length, files.length)
    const running = data.sources.find((s) => s.status === 'running')
    await captureTrace(running)
    const failed = data.sources.filter((s) => s.status === 'failed')
    assert.equal(failed.length, 0, failed.map((s) => s.name + ' ' + s.error).join(','))
    if (running && (previous !== running.name || seconds() - tick > 30)) {
      console.log(seconds() + 's', running.name, Math.round(running.at) + 's', running.device || 'starting')
      previous = running.name
      tick = seconds()
    }
    if (!seen.size && data.hits.length) {
      await page.locator('.capture-body').first().click()
      await page.waitForFunction(() => !document.querySelector('video')?.paused)
      await page.keyboard.press('Enter')
      console.log('First playable result at', seconds() + 's')
      seen.add('first')
    }
    for (const [i, source] of data.sources.entries()) {
      if (source.status !== 'done' || seen.has(i)) continue
      seen.add(i)
      assert.equal(source.name, files[i][0])
      assert.equal(source.processed, files[i][1])
      assert.equal(source.sha, files[i][2])
      assert.equal(source.gaps.length, 0)
      assert.equal(source.turn || 0, db[i].turn || 0)
      const hits = data.hits.filter((h) => h.source === source.id)
      const matches = checkpoints[i].map(([label, time, x, y]) =>
        hits
          .map((h, j) => ({ h, j }))
          .filter(
            ({ h }) =>
              h.labels.includes(label) &&
              h.route.some(
                ([t, l, u, r, b]) =>
                  Math.abs(t - time) <= 0.36 &&
                  Math.abs((l + r) * 0.5 - x) < 0.116 &&
                  Math.abs((u + b) * 0.5 - y) < 0.19,
              ),
          )
          .map(({ j }) => j),
      )
      const blank = empty[i].filter((t) => !hits.some((h) => h.start <= t && h.end >= t)).length
      const row = {
        file: source.name,
        frames: source.processed,
        device: source.device,
        seconds: seconds(),
        hits: hits.length,
        people: hits.filter((h) => h.labels.includes(1)).length,
        vehicle: hits.filter((h) => h.labels.some((l) => l !== 1)).length,
        matchingTracks: matches,
        empty: blank,
      }
      console.log(JSON.stringify(row))
      report.push(row)
      if (!process.env.CI) await writeFile(join(output, 'public-' + i + '.json'), JSON.stringify(hits))
    }
    if (report.length === files.length) break
    if (seconds() > 1150) throw Error('Processing timed out')
    await delay(650)
  }
  const data = await state()
  for (const [i, list] of checkpoints.entries()) {
    const r = report[i]
    assert.equal(r.empty, empty[i].length, 'Check empty intervals in ' + r.file)
    for (const [j, ids] of r.matchingTracks.entries()) {
      assert.ok(ids.length, 'Missing checkpoint ' + list[j].join(' / ') + ' in ' + r.file)
      for (let k = 0; k < j; k++)
        if (list[k][1] === list[j][1]) {
          assert.ok(
            new Set(ids.concat(r.matchingTracks[k])).size >= 2,
            'Two simultaneous objects must have separate records',
          )
        }
    }
  }
  const inspect = async (target, txt) => {
    await btn(target).click()
    const count = report.reduce((n, r) => n + r[txt], 0)
    await page.waitForFunction(
      (n) => Number(document.querySelector('.tab-line em')?.textContent) === n,
      count,
    )
    const card = page.locator('.capture-body').first()
    await card.click()
    await page.waitForFunction(() => !document.querySelector('video')?.paused)
    await page.keyboard.press('Enter')
    const viewed = await page.locator('.capture.selected').getAttribute('data-hit')
    const hit = data.hits.find((h) => h.id === viewed)
    assert.ok(hit)
    await page.waitForFunction((t) => {
      const v = document.querySelector('video')
      return v.paused && !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - t) < 0.002
    }, hit.shot)
    assert.deepEqual(await check(), [])
    if (process.env.OMNI_TEST_SCREENSHOTS === '1') await shot(txt)
    console.log('Review', txt, count, 'items, original seek', hit.shot)
  }
  await inspect('找人', 'people')
  await inspect('找车', 'vehicle')
  await btn('跳过空白连播').click()
  await page.waitForFunction(() => !document.querySelector('video')?.paused)
  const windows = page.locator('.reel-bar span')
  const firstSegment = await windows.innerText()
  assert.match(firstSegment, /^1 \/ \d+ 段/)
  const total = Number(firstSegment.split('/')[1].trim().split(' ')[0])
  assert.ok(total >= 2 && total <= data.hits.length)
  await btn('下一段（↓）').click()
  await page.waitForFunction(
    () =>
      document.querySelector('.reel-bar span')?.innerText.startsWith('2 /') &&
      !document.querySelector('video')?.paused,
  )
  await btn('停止连播').click()
  await page.waitForFunction(() => document.querySelector('video')?.paused)
  console.log('Merged playback of vehicle results', total, 'segments')
  if (street) {
    const moto = data.sources.at(-1)
    assert.equal(moto.meta.width, 240)
    assert.equal(moto.meta.height, 320)
    await page.locator('.file-item').last().click()
    await page.waitForFunction((id) => {
      const v = document.querySelector('video')
      return v.currentSrc.includes(id) && v.readyState >= 2
    }, moto.id)
    await page.locator('.target-line .targets button').first().click()
    await btn('细选目标类别').click()
    await btn('摩托车').click()
    await btn('应用').click()
    await page.locator('.capture-body').first().click()
    await page.waitForFunction(() => !document.querySelector('video').paused)
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => {
      const v = document.querySelector('video')
      const r = v.getBoundingClientRect()
      return v.paused && !v.seeking && Math.abs(r.width / r.height - 0.75) < 0.005
    })
    await page.waitForFunction(() => {
      const img = document.querySelector('.capture.selected .photo img')
      return img && img.naturalWidth === 240 && img.naturalHeight === 320
    })
    console.log('Motorcycle only, clockwise preview, playback and capture checked on 205 frames')
  }
  const end = await state()
  assert.deepEqual(
    data.hits.map((h) => h.id),
    end.hits.map((h) => h.id),
  )
  assert.ok(end.sources.every((s) => s.status === 'done'))
  assert.ok(end.hits.every((h) => h.review === 'new'))
  const summary = { os: process.platform, arch: process.arch, elapsed: seconds(), report }
  await writeFile(join(output, 'real-results.json'), JSON.stringify(summary, null, 2))
  if (process.env.GITHUB_STEP_SUMMARY) {
    const md = [
      street ? '### 城市实拍整片检查' : '### 固定机位实拍整片检查',
      '',
      '| 实拍文件 | 解码帧 | 抓拍 | 找人 | 找车 | 定点命中 | 空窗无干扰 |',
      '|---|---:|---:|---:|---:|---:|---:|',
      ...report.map(
        (r, i) =>
          '| ' +
          [
            r.file,
            r.frames,
            r.hits,
            r.people,
            r.vehicle,
            r.matchingTracks.filter((a) => a.length).length + '/' + checkpoints[i].length,
            empty[i].length ? r.empty + '/' + empty[i].length : '—',
          ].join(' | ') +
          ' |',
      ),
      '',
      '抽查不能代表总体准确率。骑行可同时出现在人车两栏。只在临时目录处理公开样片，不上传媒体。[样片作者和许可](https://github.com/BA7IEE/OmniFrame/blob/main/tests/SOURCES.md)',
      '',
    ]
    await writeFile(process.env.GITHUB_STEP_SUMMARY, md.join('\n'), { flag: 'a' })
  }
  console.log('Public recordings validated', seconds() + 's')
} catch (e) {
  if (trace && process.env.GITHUB_ACTIONS === 'true') {
    await mkdir('build/public-trace', { recursive: true })
    await writeFile('build/public-trace/shibuya.ndjson', trace, { flag: 'wx' })
  }
  if (!process.env.CI) await shot('error').catch(() => {})
  throw e
} finally {
  await finish()
}
