"""Create local viewing copies and review clips without changing the original."""
from __future__ import annotations
import os
import time
from fractions import Fraction
from pathlib import Path

import av
from media import MediaError, opened, origin, position, seek, still, frame_rate

CLOCK = Fraction(1, 90000)


def convert(job, send):
    start, end = float(job.get("start",0)), float(job.get("end") or 1e12)
    destination = Path(job["out"])
    partial = destination.with_suffix(".part")
    if destination.exists():
        raise MediaError("输出文件已存在，请选择其他位置。")
    count, last, tick = 0, -1, time.monotonic()
    with opened(job["path"]) as (src, video), av.open(str(partial), "w", format="mp4",
                                                        options={"movflags":"+faststart"}) as dest:
        base = origin(video)
        source_audio = src.streams.audio[0] if src.streams.audio else None
        streams = [video] + ([source_audio] if source_audio else [])
        rate = frame_rate(video)
        if rate > 120 or rate < 1:
            rate = 25
        video_out = dest.add_stream("libx264", rate=rate)
        video_out.codec_context.pix_fmt = "yuv420p"
        w, h = video.codec_context.width, video.codec_context.height
        turn = job.get("turn",0)
        if (job.get("rotation", 0) - turn) % 180:
            w, h = h, w
        factor = min(1., job.get("limit", max(w,h)) / max(w,h))
        video_out.codec_context.width, video_out.codec_context.height = max(2,int(w*factor)//2*2), max(2,int(h*factor)//2*2)
        video_out.codec_context.thread_count = 3
        video_out.time_base = video_out.codec_context.time_base = CLOCK
        video_out.codec_context.options = {"crf":"18","preset":"veryfast","bf":"0","g":"48"}
        if source_audio:
            sound = dest.add_stream("aac", rate=48000)
            sound.codec_context.layout = "stereo"
            sound.codec_context.bit_rate = 160000
            resample = av.AudioResampler(format="fltp", layout="stereo", rate=48000)
            cursor = None

            def audio_chunk(chunk):
                nonlocal cursor
                chunk.pts, chunk.time_base = cursor, Fraction(1, 48000)
                cursor += chunk.samples
                for packet in sound.encode(chunk):
                    dest.mux(packet)
        seek(src, video, max(0.,start-.05))
        for frame in src.decode(*streams):
            if frame.pts is None:
                continue
            t = position(frame,base)
            if t < start-.00001:
                continue
            if t >= end:
                if isinstance(frame, av.VideoFrame):
                    break
                continue
            if isinstance(frame, av.VideoFrame):
                pts = max(0,round((t-start)*90000))
                if pts <= last:
                    continue
                last = pts
                if (frame.rotation - turn) % 360:
                    frame = av.VideoFrame.from_image(still(frame, turn=turn))
                img = frame.reformat(width=video_out.codec_context.width, height=video_out.codec_context.height,format="yuv420p")
                img.pts = pts
                img.time_base = CLOCK
                img.pict_type = av.video.frame.PictureType.NONE
                for packet in video_out.encode(img):
                    dest.mux(packet)
                count += 1
                if time.monotonic()-tick >= .45:
                    send("converting", at=t)
                    tick = time.monotonic()
            elif source_audio:
                # Some exported recorders write competing wall timestamps for
                # consecutive audio packets. Keep sample order, retain real gaps.
                target = max(0, round((t-start)*48000))
                if cursor is None or target-cursor > 12000:
                    cursor = target
                frame.pts = None
                for chunk in resample.resample(frame):
                    audio_chunk(chunk)
        if not count:
            raise MediaError("选定时段没有画面，未导出。")
        for packet in video_out.encode(None):
            dest.mux(packet)
        if source_audio and cursor is not None:
            for chunk in resample.resample(None):
                audio_chunk(chunk)
            for packet in sound.encode(None):
                dest.mux(packet)
    os.replace(partial, destination)
    send("converted", frames=count)
