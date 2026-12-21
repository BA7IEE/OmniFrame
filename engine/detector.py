"""RF-DETR Nano inference on a sparse PTS schedule with per-box image change evidence."""
from __future__ import annotations
import hashlib
import os
import platform
import threading
from pathlib import Path
os.environ["ORT_DISABLE_TELEMETRY"] = "1"
import numpy as np
import onnxruntime as ort

ort.disable_telemetry_events()
MODEL_SHA = "0e0e43166d9d7b7adab7b1be1127be910e0809f5e49a1ac7b43e58ace3e33649"
ALLOWED = (1, 2, 3, 4, 6, 8)


def scale_indices(length):
    x = np.clip((np.arange(384, dtype=np.float32) + .5) * (length / 384) - .5, 0, length - 1)
    low = x.astype(np.int32)
    return low, np.minimum(low + 1, length - 1), (x - low).astype(np.float32)


class Detector:
    def __init__(self, model, threads=4, accelerator_cache=None):
        with Path(model).open("rb") as file:
            if hashlib.file_digest(file, "sha256").hexdigest() != MODEL_SHA:
                raise ValueError("模型校验失败，请重新安装完整应用。")
        opts = ort.SessionOptions()
        opts.inter_op_num_threads = 1
        opts.intra_op_num_threads = max(1, min(int(threads), os.cpu_count() or 1, 8))
        opts.log_severity_level = 3
        opts.add_session_config_entry("session.intra_op.spin_duration_us", "700")
        self.session = ort.InferenceSession(str(model), opts, providers=["CPUExecutionProvider"])
        self.name = self.session.get_inputs()[0].name
        self.mean = np.float32([.485, .456, .406])
        self.sd = np.float32([.229, .224, .225])
        self.size = None
        self.turn = 0
        self.previous = None
        self.last_time = None
        self.accelerated = None
        self.mode = "CPU"
        if (accelerator_cache and platform.system() == "Darwin" and platform.machine() == "arm64"
                and "CoreMLExecutionProvider" in ort.get_available_providers()):
            # Allow the first frame to be analysed immediately. Switch only
            # after a local warm-up with an all-zero tensor has succeeded.
            self.mode = "preparing"
            threading.Thread(target=self._warm, args=(model,accelerator_cache,threads), daemon=True).start()

    def _warm(self, model, folder, threads):
        try:
            cache = Path(folder) / MODEL_SHA[:16]
            cache.mkdir(parents=True, exist_ok=True, mode=0o700)
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = max(1,min(4,int(threads)))
            opts.inter_op_num_threads = 1
            opts.log_severity_level = 3
            options = {"MLComputeUnits":"CPUAndGPU", "ModelFormat":"MLProgram",
                       "RequireStaticInputShapes":"1", "ModelCacheDirectory":str(cache)}
            s = ort.InferenceSession(str(model), opts, providers=[
                ("CoreMLExecutionProvider",options), "CPUExecutionProvider"])
            if "CoreMLExecutionProvider" in s.get_providers():
                s.run(None, {self.name:np.zeros((1,3,384,384),np.float32)})
                self.accelerated = s
                self.mode = "Core ML"
            else:
                self.mode = "CPU"
        except Exception:
            self.mode = "CPU"

    def scale(self, frame):
        image = frame.to_ndarray(format="rgb24")
        rotation = frame.rotation - self.turn
        if rotation % 360:
            image = np.rot90(image, rotation // 90)
        h, w = image.shape[:2]
        if self.size != (w, h):
            self.size = (w, h)
            a, b, fx = scale_indices(w)
            c, d, fy = scale_indices(h)
            self.x = a[None, :], b[None, :], fx[None, :, None]
            self.y = c[:, None], d[:, None], fy[:, None, None]
        x0, x1, fx = self.x
        y0, y1, fy = self.y
        top = image[y0, x0] * (1 - fx) + image[y0, x1] * fx
        bottom = image[y1, x0] * (1 - fx) + image[y1, x1] * fx
        return top * (1 - fy) + bottom * fy

    @staticmethod
    def luma(image):
        lum = (image[:, :, 0] * .299 + image[:, :, 1] * .587 + image[:, :, 2] * .114)
        # Reduce compression noise without washing out distant people.
        return (lum + np.roll(lum, 1, 0) + np.roll(lum, 1, 1)) / 3

    def prime(self, frame, t):
        self.previous, self.last_time = self.luma(self.scale(frame)), t

    def detect(self, frame, t):
        image = self.scale(frame)
        lum = self.luma(image)
        delta = None
        if self.previous is not None:
            diff = lum - self.previous
            delta = np.abs(diff - np.median(diff[::8, ::8])) > 13
        if self.last_time is None or t - self.last_time >= .155 or t <= self.last_time:
            self.previous, self.last_time = lum, t
        x = (image / 255 - self.mean) / self.sd
        data = np.ascontiguousarray(x.transpose(2, 0, 1)[None], dtype=np.float32)
        try:
            boxes, logits = (self.accelerated or self.session).run(["dets", "labels"], {self.name: data})
        except Exception:
            if not self.accelerated:
                raise
            self.accelerated = None
            self.mode = "CPU"
            boxes, logits = self.session.run(["dets", "labels"], {self.name: data})
        labels = logits[0].argmax(axis=1)
        scores = 1 / (1 + np.exp(-np.clip(logits[0].max(axis=1), -40, 40)))
        valid = np.flatnonzero((scores >= .075) & np.isin(labels, ALLOWED))
        out = []
        for index in valid[np.argsort(-scores[valid])]:
            x, y, w, h = boxes[0, index]
            l, u, r, b = [round(float(k), 6) for k in np.clip([x - w/2, y - h/2, x + w/2, y + h/2], 0., 1.)]
            if r - l < .004 or b - u < .006:
                continue
            change = -1.
            if delta is not None:
                change = round(float(delta[int(u*384):int(b*384)+1, int(l*384):int(r*384)+1].mean()), 4)
            out.append([int(labels[index]), round(float(scores[index]), 5), l, u, r, b, change])
        return out
