"""Package only the selected desktop bundle, with a checksum and archive validation."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
base = Path(os.environ.get('OMNI_OUT', ROOT / 'release')).resolve()
out = Path(os.environ.get('OMNI_ARTIFACTS', ROOT / 'build/artifacts')).resolve()
out.mkdir(parents=True, exist_ok=True)
version = json.loads((ROOT/'package.json').read_text(encoding='utf8'))['version']
mode = sys.argv[1]
if mode not in ('win','mac'):
    raise SystemExit('Expected win or mac')
windows = mode == 'win'
label = 'win-x64' if windows else 'mac-arm64'
archive = out / f'OmniFrame-{version}-{label}.zip'
if archive.exists():
    raise SystemExit('Archive already exists. Choose a new OMNI_ARTIFACTS folder.')
app = base / ('OmniFrame-Windows-x64' if windows else '万帧 OmniFrame.app')
if not app.is_dir():
    raise SystemExit('Build the application before archiving it.')
if windows:
    with zipfile.ZipFile(archive,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as bundle:
        for p in sorted(app.rglob('*')):
            if p.is_file() and p.name!='.DS_Store':
                bundle.write(p, p.relative_to(base).as_posix())
else:
    subprocess.run(['codesign','--verify','--strict','--deep',app],check=True)
    subprocess.run(['ditto','-c','-k','--sequesterRsrc','--keepParent',app,archive],check=True)
with zipfile.ZipFile(archive) as stream:
    if stream.testzip() is not None:
        raise SystemExit('Damaged archive')
    entries=stream.namelist()
    for suffix in ('/app.asar','/rf-detr-nano.onnx','/NOTICE.txt',
                   '/OmniFrame.exe' if windows else '/MacOS/OmniFrame',
                   '/engine/python.exe' if windows else '/engine/omni-engine'):
        if not any(name.endswith(suffix) for name in entries):
            raise SystemExit('Missing component '+suffix)
    if any(name.lower().endswith(('.mp4','.mov','.avi','.mkv','.webm','.m4v','.sqlite','.ndjson','.env',
                                   'activation.json','authority.dat','device-v1.bin','.ofvault','.oflicense','.pem','.key','.der'))
           for name in entries):
        raise SystemExit('Unexpected media or data in app image')
with archive.open('rb') as file:
    sha=hashlib.file_digest(file,'sha256').hexdigest()
check=f'{sha}  {archive.name}'
archive.with_suffix('.zip.sha256').write_text(check+'\n',encoding='ascii')
print(check)
