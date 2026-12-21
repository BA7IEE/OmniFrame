"""Sequential video decoding with resumable, append-only inference checkpoints."""
from __future__ import annotations
import hashlib
import json
import os
import struct
import time
from pathlib import Path
from media import MediaError, opened, origin, position, seek, frame_rate
from photographs import Photographs
from detector import Detector
from passages import Passages

_model = _config = None


def model_for(job):
    global _model, _config
    config = (job["model"], job["threads"], job.get("acceleratorCache"))
    if _config != config:
        _model = Detector(*config)
        _config = config
    _model.previous = _model.last_time = None
    _model.turn = job.get("turn",0)
    return _model


def checkpoint(path, on_row):
    """Replay only complete lines. A killed process may leave an incomplete last line."""
    last, index = -1., -1
    if path.exists():
        with path.open("r+b") as file:
            while True:
                offset = file.tell()
                line = file.readline()
                if not line:
                    break
                if not line.endswith(b"\n"):
                    file.truncate(offset)
                    break
                i, t, items = json.loads(line)
                if i <= index or t <= last:
                    raise MediaError("进度文件不连续，请重新建立任务。")
                on_row(t, items)
                last, index = t, i
    return last, index


def run(job, send):
    turn = job.get("turn", 0)
    if turn not in (0,90,180,270):
        raise MediaError("画面方向无效。")
    with Photographs(job["path"], job["folder"], send, turn) as photos:
        process(job, send, photos)


def process(job, send, photos):
    source = job["path"]
    folder = Path(job["folder"])
    folder.mkdir(parents=True, exist_ok=True)
    rate = int(job["rate"])
    if rate not in (0, 2, 5, 10):
        raise MediaError("不支持的分析速度。")
    stat = os.stat(source)
    send("phase", name="核验原片")
    with open(source, "rb") as f:
        h = hashlib.sha256()
        start = tick = time.monotonic()
        while data := f.read(4 * 1024 * 1024):
            h.update(data)
            if time.monotonic() - tick > .45:
                send("phase", name=f"核验原片 {f.tell()*100//max(1,stat.st_size)}%")
                tick = time.monotonic()
        digest = h.hexdigest()
    if job.get("sha") and digest != job["sha"]:
        raise MediaError("当前文件与原片内容不同，请重新定位原片。")
    send("hash", sha=digest)
    manifest = folder / "input.json"
    params = {"v": 1, "source": digest, "rate": rate}
    if job.get("turn"):
        params["turn"] = job["turn"]
    if manifest.exists():
        if json.loads(manifest.read_text("utf8")) != params:
            raise MediaError("进度与所选录像不符，请重新建立任务。")
    else:
        tmp = manifest.with_suffix(".part")
        tmp.write_text(json.dumps(params), "utf8")
        os.replace(tmp, manifest)
    journal = folder / "observations.ndjson"
    pts = folder / "timeline.bin"
    tracker = Passages()
    count, tick = 0, time.monotonic()
    known = set(job.get("known", []))

    def deliver(items):
        nonlocal count
        for item in items:
            count += 1
            key = item["key"]
            if key in known and (folder / (key+".jpg")).exists() and (folder / (key+".small.jpg")).exists():
                continue
            route = item["route"]
            if len(route)>70:
                item["route"] = route[:-1:(len(route)+68)//69] + [route[-1]]
            photos.submit(item)

    def feed(t, detections):
        deliver(tracker.advance(t, detections))

    send("phase", name="恢复上次进度" if journal.exists() else "加载识别模型")
    resume, index = checkpoint(journal, feed)
    if index >= 0 and (not pts.exists() or pts.stat().st_size < (index+1)*8):
        raise MediaError("本地帧索引异常，请重新建立任务。")
    model = model_for(job)
    send("phase", name="正在分析")
    with opened(source) as (container, video), journal.open("ab") as log, pts.open("r+b" if pts.exists() else "wb") as timeline:
        base = origin(video)
        fps = float(frame_rate(video))
        nominal = float(video.duration * video.time_base) if video.duration else 0
        last, bucket, checked = resume, int(resume*rate+1e-6) if index>=0 else -1, 0
        tail = 1/max(1.,fps)
        if index >= 0:
            timeline.truncate((index+1)*8)
            timeline.seek(0, 2)
            seek(container,video,max(0.,resume-.55))
        started = tick = time.monotonic()
        for frame in container.decode(video):
            t = max(0.,position(frame, base))
            if t <= resume + .000001:
                if abs(t-resume) < .00001:
                    model.prime(frame,t)
                    tail = float(frame.duration * frame.time_base) if frame.duration else tail
                continue
            if t <= last:
                raise MediaError("录像时间戳出现重复或倒退，请检查原片。")
            if frame.is_corrupt:
                raise MediaError("遇到损坏的视频帧，请核对未分析部分。")
            if last >= 0 and t-last > max(3., 5/max(fps,.1)):
                send("gap", start=last, end=t)
            last = t
            index += 1
            tail = float(frame.duration * frame.time_base) if frame.duration else 1/max(1.,fps)
            timeline.write(struct.pack("<d",t))
            slot = int(t*rate+1e-6) if rate else index
            if slot <= bucket:
                continue
            bucket = slot
            detections = model.detect(frame,t)
            checked += 1
            timeline.flush()
            log.write((json.dumps([index,t,detections], separators=(",",":"))+"\n").encode())
            log.flush()
            feed(t,detections)
            if detections:
                photos.remember(t, frame, tracker)
            photos.drain()
            now = time.monotonic()
            if now-tick >= .38 or checked == 1:
                send("progress", at=t, frames=index+1, device=model.mode, speed=round(max(0,t-max(0,resume))/(now-started),3))
                tick = now
        if index < 0:
            raise MediaError("没有解码到视频帧。")
        deliver(tracker.expire())
        photos.drain(all_items=True)
        at = last + tail
        send("progress", at=last, frames=index+1, speed=0)
        if video.frames and index+1 < video.frames:
            raise MediaError(f"只读到 {index+1} 帧，原片标注有 {video.frames} 帧。请检查文件是否完整。")
        if nominal and nominal - at > max(.4,2.5/max(1.,fps)):
            raise MediaError("录像在标注的结束时间前中断，请检查原片。")
        after = os.stat(source)
        if stat.st_size != after.st_size or stat.st_mtime_ns != after.st_mtime_ns:
            raise MediaError("分析期间文件发生变化，请重新核对原片。")
        send("done", at=round(at,7), frames=index+1, count=count, elapsed=round(time.monotonic()-start,2))
