"""Write accurate thumbnails in the background while keeping memory bounded."""
from collections import OrderedDict, deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os

from media import still, get_frame, jpeg, MediaError
from PIL import Image


class Photographs:
    # Retain recently decoded candidate frames rather than repeatedly seeking
    # backward from a distant keyframe. Long passages can still use exact seeks.
    FRAME_BUDGET = 96 * 1024 ** 2
    JPEG_BUDGET = 10 * 1024 ** 2
    QUEUE_SIZE = 5

    def __init__(self, source, folder, send, turn=0):
        self.source, self.folder = source, Path(folder)
        self.turn = turn
        self.send = send
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="snapshots")
        self.frames, self.jpg = OrderedDict(), OrderedDict()
        self.frame_size = self.jpg_size = 0
        self.pending = deque()

    def __enter__(self):
        return self

    def __exit__(self, exc, value, traceback):
        self.frames.clear()
        self.pool.shutdown(wait=True, cancel_futures=exc is not None)

    def remember(self, t, frame, passages):
        size = sum(p.buffer_size for p in frame.planes)
        if size > self.FRAME_BUDGET:
            return
        self.frames[t] = frame, size
        self.frame_size += size
        if self.frame_size <= self.FRAME_BUDGET and len(self.frames) <= 90:
            return
        primary = {e["shot"] for e in passages.waiting}
        primary.update(v.best.t for v in passages.tracker.tracks if v.best)
        while self.frame_size > self.FRAME_BUDGET or len(self.frames) > 90:
            # Keep at least a few recent observations to cover a new movement.
            key = next((s for s in self.frames if s < t-.55 and s not in primary),
                       next(iter(self.frames)))
            self.frame_size -= self.frames.pop(key)[1]

    def submit(self, event):
        self.drain()
        t = event["shot"]
        handle = self.frames.get(t, (None,))[0]
        if handle is not None and sum(p.buffer_size for p in handle.planes) > 16 * 1024**2:
            self.drain(all_items=True)
        task = self.pool.submit(self._save, event["key"], t, handle)
        self.pending.append((task, event))

    def drain(self, all_items=False):
        # Only the main thread emits messages. Progress and event rows must not
        # interleave on the JSON pipe. Preserve the original deterministic order.
        while self.pending:
            job, event = self.pending[0]
            if not job.done() and not all_items and len(self.pending) < self.QUEUE_SIZE:
                break
            job.result()
            self.pending.popleft()
            self.send("event", event=event)

    def _save(self, key, t, frame):
        pair = self.jpg.get(t)
        if not pair:
            if frame is not None:
                image = still(frame, 1600, self.turn)
            else:
                image, actual = get_frame(self.source, t, 1600, self.turn)
                if abs(actual - t) > .001:
                    raise MediaError("抓拍时间与原片不一致，请检查录像时间戳。")
            full = jpeg(image, 92)
            image.thumbnail((560,560), Image.Resampling.LANCZOS)
            pair = (full, jpeg(image, 85))
            self.jpg[t] = pair
            self.jpg_size += sum(map(len,pair))
            while self.jpg_size > self.JPEG_BUDGET:
                self.jpg_size -= sum(map(len,self.jpg.popitem(last=False)[1]))
        for suffix, data in zip((".jpg",".small.jpg"),pair):
            path = self.folder / (key + suffix)
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(data)
            os.replace(tmp,path)
