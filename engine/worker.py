"""One JSON job on stdin. Stdout carries only JSON messages, never raw file paths."""
import json
import os
from pathlib import Path
import sys
import av
from media import MediaError, probe, jpeg, get_frame, opened, seek, position, origin


def emit(kind, **fields):
    print(json.dumps(dict(type=kind, **fields), ensure_ascii=True, separators=(",",":"), allow_nan=False), flush=True)


def reason(error):
    if isinstance(error, MediaError):
        return str(error)
    if isinstance(error, FileNotFoundError):
        return "找不到原片或运行文件，请检查磁盘和文件位置。"
    if isinstance(error, PermissionError):
        return "没有读写权限，请检查录像和保存位置。"
    if isinstance(error, OSError) and error.errno == 28:
        return "保存空间不足，请腾出空间后继续。"
    if isinstance(error, av.error.FFmpegError):
        return "无法完整解码此录像。请检查文件是否损坏，或从录像机重新导出 MP4。"
    if isinstance(error, ValueError) and str(error).startswith("模型校验"):
        return str(error)
    return "本机处理失败，请检查文件和剩余空间后重试。（" + type(error).__name__ + "）"


def process(request):
    op = request["op"]
    if op == "analyze":
        from analyze import run
        run(request, emit)
    elif op == "probe":
        for file in request["files"]:
            try:
                info = probe(file["path"])
                emit("metadata", id=file["id"], info=info)
            except Exception as e:
                emit("metadata", id=file["id"], error=reason(e))
    elif op == "convert":
        from render import convert
        convert(request,emit)
    elif op == "snapshot":
        image, at = get_frame(request["path"],request["at"],turn=request.get("turn",0))
        if request.get("deliver") and abs(at-request["at"])>.001:
            raise MediaError("原片与抓拍时间不一致，请核对原片。")
        with open(request["out"], "xb") as file:
            file.write(jpeg(image,96))
        if request.get("thumbnail"):
            image.thumbnail((560,560))
            with open(request["thumbnail"],"xb") as file:
                file.write(jpeg(image,85))
        emit("saved", at=at)
    elif op == "step":
        t = float(request["at"])
        with opened(request["path"]) as (container, video):
            base = origin(video)
            seek(container, video, max(0., t-1.))
            previous = current = 0.
            target = None
            for frame in container.decode(video):
                s = max(0., position(frame, base))
                if s > t+.0001:
                    target = s
                    break
                previous, current = current, s
            emit("step", at=previous if request["direction"] < 0 else (target if target is not None else current))
    elif op == "health":
        from detector import Detector
        import numpy as np
        session = Detector(request["model"],2)
        y = session.session.run(["dets","labels"], {session.name:np.zeros((1,3,384,384),dtype=np.float32)})
        if len(y) != 2 or not all(np.isfinite(a).all() for a in y):
            raise MediaError("识别引擎自检失败，请重新安装。")
        emit("healthy", decoders=[av.Codec(name,"r").name for name in ("h264","hevc")],
             encoder=av.Codec("libx264","w").name)
    else:
        raise MediaError("未知处理请求。")


def main():
    for line in sys.stdin.buffer:
        request = json.loads(line)
        if request.get("reuse") is not True:
            process(request)
            return
        try:
            process(request)
        except Exception as e:
            emit("failure", message=reason(e))
        emit("idle")


if __name__ == "__main__":
    try:
        main()
    except BrokenPipeError:
        sys.exit(1)
    except Exception as e:
        if os.environ.get("OMNI_ENGINE_DEBUG")=="1":
            import traceback
            traceback.print_exc(file=sys.stderr)
        emit("failure", message=reason(e))
        sys.exit(1)
