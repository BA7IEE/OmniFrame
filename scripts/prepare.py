"""Get pinned public build inputs. No installer or network access is needed at runtime."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / 'build'
SDK = Path(os.environ.get('OMNI_SDK', BUILD / 'sdk')).resolve()
NAME = 'rf-detr-nano.onnx'
SHA = '0e0e43166d9d7b7adab7b1be1127be910e0809f5e49a1ac7b43e58ace3e33649'


PARTS = [
    "fc41da70e3a90558d4d97d9c8b3e51c80ae9ee225bc205ade0681fc039a24d79",
    "82c5429418591d1200a8184e7a4f5aacd19626eaf14675114979dc4d12e0cb1e",
    "c2d2c1db55478325b9208acfe58d2b5e73463f7c54e729d804a886cf12891df6",
    "f4e06449ff83606fec51fb1c5db57ab7bae068cd16c0ad00b5e7aeae7e1758fe",
    "56647b2774e02cb72d9859caf507c704bdc9e654f3642738d33ac35843a2afab",
    "98c76c230868331516fdd4d526dc1b953f05f41bedf8e6814011b98a5887e9a9",
    "26dd166e1f8a0080f973195ee88647624ee7b287ce0e5ccc6acb2d002d2df9b2",
    "03900ff5b98072b0ad0262cb23d889812ad183dcb7014a3237313d6dcc396ef9",
]


def fetch_model():
    target = ROOT / "resources" / "models" / NAME
    if target.exists():
        if digest(target) != SHA:
            raise SystemExit("Incorrect model checksum. Move the invalid file aside and retry.")
    else:
        url = "https://github.com/BA7IEE/OmniFrame/releases/download/models-v1/"
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_suffix(".part")
        with temp.open("wb") as writer:
            for i, sha in enumerate(PARTS, 1):
                name = f"{NAME}.{i:03d}"
                path = SDK / "model" / name
                ensure(url + name, path, sha)
                with path.open("rb") as reader:
                    shutil.copyfileobj(reader, writer, length=1024 * 1024)
        if digest(temp) != SHA:
            raise SystemExit("Invalid combined model checksum")
        temp.replace(target)
    print("Verified RF-DETR Nano", flush=True)


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def ensure(url, dest, expected):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        if digest(dest) != expected:
            raise SystemExit(f'Bad checksum for {dest.name}. Move the incorrect file aside before retrying.')
        print(f'Verified local {dest.name}', flush=True)
        return
    for attempt in range(4):
        try:
            with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as f:
                temp = Path(f.name)
                print(f'Downloading {dest.name}', flush=True)
                req = urllib.request.Request(url, headers={'User-Agent': 'OmniFrame-CI/0.1 (https://github.com/BA7IEE/OmniFrame)'})
                with urllib.request.urlopen(req, timeout=90) as src:
                    shutil.copyfileobj(src, f, length=1024 * 1024)
            if digest(temp) != expected:
                raise ValueError('Download checksum mismatch')
            temp.replace(dest)
            print(f'Checked {dest.name}', flush=True)
            return
        except (OSError, ValueError) as err:
            if attempt == 3:
                raise SystemExit(f'Could not get {dest.name}: {err}') from err
            time.sleep(2 * (attempt + 1))
        finally:
            if 'temp' in locals():
                temp.unlink(missing_ok=True)


def run(*args):
    subprocess.run([sys.executable, '-m', *map(str, args)], check=True, cwd=ROOT)


def windows():
    ensure('https://github.com/electron/electron/releases/download/v44.10.2/electron-v44.10.2-win32-x64.zip',
           SDK / 'win-electron.zip', '7af18e85a1537b832924ae3b0e5146602f2f4f4b0c77c74e4ae0dc251ca338f9')
    ensure('https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip',
           SDK / 'win-embed.zip', '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3')
    for target, req in [('win-python/packages', ['-r', 'engine/requirements.txt']),
                        ('win-runtime', ['msvc-runtime==14.51.36231'])]:
        run('pip', 'install', '--disable-pip-version-check', '--target', BUILD / target, '--upgrade',
            '--platform', 'win_amd64', '--only-binary=:all:', '--python-version', '3.12', '--no-compile',
            '--implementation', 'cp', '--abi', 'cp312', *req)


def mac():
    if sys.platform != 'darwin':
        raise SystemExit('Build macOS packages on a Mac')
    run('PyInstaller', '--name', 'omni-engine', '--onedir', '--noconfirm', '--noupx',
        '--workpath', 'build/macos-work', '--specpath', 'build', '--distpath', 'build/mac-backend',
        '--exclude-module', 'tkinter', '--exclude-module', 'pytest', '--exclude-module', 'matplotlib',
        '--hidden-import', 'av._bundle', '--collect-submodules', 'av', '--collect-binaries', 'onnxruntime',
        'engine/worker.py')


if __name__ == '__main__':
    if sys.version_info[:2] != (3, 12):
        raise SystemExit('Use CPython 3.12 for the build.')
    target = sys.argv[1] if len(sys.argv) > 1 else 'model'
    if target not in ('model', 'win', 'mac', 'both'):
        raise SystemExit('Expected model, win, mac or both')
    fetch_model()
    if target in ('win', 'both'):
        windows()
    if target in ('mac', 'both'):
        mac()
