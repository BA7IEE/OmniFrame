import type { Hit, Source } from '../shared/types'
import { labelText, time, uncertain, wallClock } from '../shared/logic'

export type Entry = { h: Hit; s: Source; key: string; picture: string; clip: string; at: number }

const escape = (content: string) =>
  content
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
function relative(file: string) {
  const parts = file.replaceAll('\\', '/').split('/')
  if (parts.length !== 2 || !['抓拍', '片段'].includes(parts[0]) || !/^\d+_[\d-]+\.(jpg|mp4)$/.test(parts[1]))
    return ''
  return './' + parts.map(encodeURIComponent).join('/')
}
const percent = (v: number) =>
  Number.isFinite(v) ? (Math.max(0, Math.min(1, v)) * 100).toFixed(3) + '%' : '0%'
function card({ h, s, key, picture, clip, at }: Entry) {
  const stamp = s.clock == null ? '' : wallClock(s.clock, h.shot)
  const state = h.dismissed ? '已排除' : { new: '未看', seen: '已看', check: '待核实' }[h.review]
  const status = [
    h.star ? '重点' : '',
    state,
    h.manual ? '手动记录' : h.original ? '人工修订' : uncertain(h) ? '需辨认' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const [l, t, r, b] = h.box
  const box = h.manual
    ? ''
    : `<i aria-hidden="true" style="left:${percent(l)};top:${percent(t)};width:${percent(r - l)};height:${percent(b - t)}"></i>`
  const image = relative(picture)
  const video = relative(clip)
  return `<article>
 <div class="above"><b>${escape(key)}　${escape(labelText(h))}</b><span>${status}</span></div>
 ${image ? `<a href="${image}" class="shot" title="打开无框大图"><img loading="lazy" src="${image}" alt="抓拍 ${escape(key)}">${box}</a>` : '<p>图片未导出，请查看说明。</p>'}
 <h2>${escape(s.alias || s.name)}</h2>
 ${s.alias ? '<div class="sub">' + escape(s.name) + '</div>' : ''}
 <p>抓拍　<strong>${time(h.shot, true)}</strong>${stamp ? '　' + stamp : ''}</p>
 <div class="sub">片内　${time(h.start, true)} 至 ${time(h.end, true)}${s.turn ? '　已转正 ' + s.turn + '°' : ''}</div>
 ${h.note ? '<blockquote>' + escape(h.note) + '</blockquote>' : ''}
 <div class="links">${image ? `<a href="${image}">查看大图</a>` : ''}${video ? `<a href="${video}">播放片段</a> <span class="sub">片段内约 ${time(at, true, false)}</span>` : ''}</div>
 </article>`
}

/** A script-free, portable review sheet. No local paths, remote assets, or
 * copies of data outside the selected captures. Keep the folder together. */
export function album(name: string, records: Entry[], incomplete: boolean) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(name)} · 万帧复查图册</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f4f6f8;color:#142733;font:14px/1.55 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
main{max-width:1430px;margin:0 auto;padding:30px 4vw 70px}
header{border-bottom:1px solid #c9d6dc;padding-bottom:16px;margin-bottom:14px}
.brand,a{color:#006d67;font-weight:600}
h1{margin:8px 0 12px;font-size:25px}
h2{margin:12px 0 4px;font-size:15px}
p{margin:5px 0}
.sub,header p,.above span{color:#4b6372;font-size:13px}
.notice{color:#923d05}
section{margin-top:18px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:19px;align-items:start}
article{padding:15px;border:1px solid #d8e1e6;border-radius:10px;background:#fff;break-inside:avoid;min-width:0;max-width:800px}
.above,.links{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px}
.above{margin-bottom:10px;justify-content:space-between}
.links{margin-top:10px;gap:18px}
.shot{display:block;width:fit-content;max-width:100%;position:relative;margin:auto}
img{display:block;max-width:100%;max-height:42vh;height:auto;width:auto;border-radius:5px}
i{position:absolute;display:none;box-shadow:0 0 0 1px #152329aa, inset 0 0 0 1px #152329aa;border:2px solid #56ffe1}
input:checked~section i{display:block}
blockquote{margin:10px 0;padding:5px 12px;background:#eff7f6;white-space:pre-wrap;border-left:2px solid #13847a}
input{accent-color:#006d67}
@media print{body{background:white;font-size:11px}main{padding:0}input,label,.links{display:none}section{display:block}article{margin-bottom:12px}img{max-height:68mm}h1{font-size:18px}}
</style></head><body><main>
<header><div class="brand">万帧 OmniFrame　/　复查图册</div>
<h1>${escape(name)}</h1>
<p>本次导出 ${records.length} 条　·　重点 ${records.filter((r) => r.h.star).length} 条　·　待核实 ${records.filter((r) => r.h.review === 'check').length} 条</p>
${incomplete ? '<p class="notice">本次导出未全部完成，请查看同目录的说明文件。</p>' : ''}
<p>点击图片可看无框大图。完整保留导出文件夹，才能打开图片和视频。日期来自手动校准。识别可能有误或遗漏，请回原片核对。</p>
</header>
<input type="checkbox" id="boxes" checked> <label for="boxes">显示目标提示框</label>
<section>${records.map(card).join('\n')}</section>
</main></body></html>`
}
