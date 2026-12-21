"""Reproduce the public Nano export in an empty development directory."""
import hashlib
import os
from pathlib import Path
import sys

weights = Path(sys.argv[1]).resolve()
with weights.open('rb') as source:
    if hashlib.file_digest(source, 'sha256').hexdigest() != 'd8d6b9ee57d4d0ed2b1f305163624712a0532cb7bce0c747317984fc5457440d':
        raise SystemExit('The source checkpoint does not match the published RF-DETR Nano weights.')
os.environ.update(HF_HUB_OFFLINE='1', MPLCONFIGDIR=str(Path('mpl').resolve()),
                  TORCH_HOME=str(Path('torch_cache').resolve()),
                  XDG_CACHE_HOME=str(Path('cache').resolve()), RF_HOME=str(Path('rfhome').resolve()))
import torch
from rfdetr import RFDETRNano
torch.set_num_threads(2)
Path('exported').mkdir()
model = RFDETRNano(device='cpu', pretrain_weights=str(weights))
model.export(output_dir='exported', format='onnx', opset_version=17, batch_size=1, verbose=False, fp16=False)
result, = Path('exported').glob('*.onnx')
with result.open('rb') as stream:
    print(result, hashlib.file_digest(stream, 'sha256').hexdigest())
