"""Local media only. All times in the application are seconds from the video start."""
from __future__ import annotations
import base64
import io
import math
import os
from contextlib import contextmanager
from pathlib import Path

import av
from PIL import Image

av.logging.set_level(av.logging.ERROR)


class MediaError(Exception):
    pass


@contextmanager
def opened(source: str):
    # Passing a file object and disabling nested protocols prevents network playlists.
    with open(source, "rb") as handle, av.open(handle, mode="r", options={
        "protocol_whitelist": "pipe", "enable_drefs": "0", "use_absolute_path": "0",
    }) as container:
        videos = [v for v in container.streams.video if not v.disposition.attached_pic & v.disposition]
        if not videos:
            raise MediaError("没有可读取的视频画面，请从录像机导出通用视频。")
        video = videos[0]
        if video.codec_context.width * video.codec_context.height > 8192 * 4320:
            raise MediaError("画面超过 8K，请换用分段导出的常规录像。")
        video.codec_context.thread_count = 2
        yield container, video


def origin(video):
    return float((video.start_time or 0) * video.time_base)


def frame_rate(video):
    # A WebM time base of 1/1000 is occasionally exposed as a 1000 fps
    # average. Keep actual presentation times and use a plausible fallback
    # only for display, final frame duration, and encoder rate selection.
    for value in (video.average_rate, video.guessed_rate, video.base_rate):
        if value and 0 < value <= 240:
            return value
    return 25


def position(frame, base):
    if frame.pts is None:
        raise MediaError("画面缺少时间戳，无法可靠定位。请重新导出原片。")
    return round(float(frame.pts * frame.time_base) - base, 7)


def seek(container, video, t):
    if t > 0:
        container.seek(max(0, int((t + origin(video)) / float(video.time_base))),
                       stream=video, any_frame=False, backward=True)


def rotated(image, rotation):
    return image.rotate(rotation, expand=True) if rotation % 360 else image


def still(frame, limit=None):
    w, h = frame.width, frame.height
    ratio = min(1, limit / max(w, h)) if limit else 1
    image = frame.to_image(width=max(1, round(w * ratio)), height=max(1, round(h * ratio)))
    return rotated(image, frame.rotation)


def jpeg(image, quality=90):
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=quality, subsampling=0 if quality >= 94 else 2)
    return buffer.getvalue()


def probe(source):
    with opened(source) as (container, video):
        duration = float(video.duration * video.time_base) if video.duration else (container.duration or 0) / av.time_base
        fps = float(frame_rate(video))
        first = next(container.decode(video), None)
        if first is None or first.is_corrupt:
            raise MediaError("读不到第一帧，请检查录像是否完整。")
        if not math.isfinite(duration) or duration < 0:
            duration = 0
        width, height = first.width, first.height
        if first.rotation % 180:
            width, height = height, width
        return dict(width=width, height=height, fps=round(fps, 5), codec=video.codec_context.name,
                    duration=round(duration, 6), frames=video.frames or 0, audio=bool(container.streams.audio),
                    rotation=first.rotation, poster=base64.b64encode(jpeg(still(first, 272), 76)).decode("ascii"))


def get_frame(source, t, limit=None):
    with opened(source) as (container, video):
        base = origin(video)
        seek(container, video, max(t - 0.001, 0))
        last = None
        for frame in container.decode(video):
            s = position(frame, base)
            if s > t + 0.0001 and last is not None:
                break
            last = frame
            if s >= t - 0.0001:
                break
        if last is None:
            raise MediaError("未能定位到该画面，请检查原片。")
        return still(last, limit), position(last, base)


def write_shot(source, folder, event):
    image, actual = get_frame(source, event["shot"], 1600)
    if abs(actual - event["shot"]) > .01:
        raise MediaError("抓拍时间与原片不一致，请检查录像时间戳。")
    dest = Path(folder) / (event["key"] + ".jpg")
    for thumb, limit in ((False, 1600), (True, 560)):
        image.thumbnail((limit, limit), Image.Resampling.LANCZOS)
        file = dest.with_suffix(".small.jpg") if thumb else dest
        tmp = file.with_suffix(".tmp")
        tmp.write_bytes(jpeg(image, 85 if thumb else 92))
        os.replace(tmp, file)
