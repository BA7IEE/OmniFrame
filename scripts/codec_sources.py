"""Archive the source distributions used by the two official PyAV wheels, without executing them."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import zipfile

from prepare import ROOT, SDK, ensure, digest


def bundle(out: Path, cache: Path) -> Path:
    manifest = ROOT / 'resources/codec-sources.json'
    entries = json.loads(manifest.read_text(encoding='utf-8'))
    version = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
    out.mkdir(parents=True, exist_ok=True)
    target = out / f'OmniFrame-{version}-codec-sources.zip'
    if target.exists():
        raise RuntimeError('Choose a fresh output folder')

    def get(entry):
        name, meta = entry
        filename = meta['file']
        if Path(filename).name != filename or not filename.endswith(('.tar.xz', '.tar.bz2', '.tar.gz')):
            raise RuntimeError('Unexpected archive name')
        url = meta['url']
        if name == 'freetype':
            url = 'https://downloads.sourceforge.net/project/freetype/freetype2/2.15.0/' + filename
        file = cache / filename
        ensure(url, file, meta['sha256'])
        return file

    with ThreadPoolExecutor(4) as pool:
        files = list(pool.map(get, entries.items()))
    if len(set(files)) != len(files):
        raise RuntimeError('Duplicate upstream filename')
    with zipfile.ZipFile(target, 'x', compression=zipfile.ZIP_STORED) as z:
        z.write(manifest, manifest.name)
        z.write(ROOT / 'resources/THIRD-PARTY.txt', 'THIRD-PARTY.txt')
        z.write(ROOT / 'resources/NOTICE.txt', 'NOTICE.txt')
        z.writestr('README.txt', '''Video component source archives for OmniFrame
PyAV 19.1.0 / pyav-ffmpeg 9.1-2 / FFmpeg 9.1

This supplement is for developers. The desktop app works without it.
The files under sources/ are upstream distributions, including licenses.
codec-sources.json records SHA-256 values, upstream URLs and filenames.

1. The pyav-ffmpeg source contains the environment, toolchains, dependency
   order and per-platform recipes in .github/workflows/build-ffmpeg.yml,
   scripts/build-ffmpeg.py, scripts/pkg.py and the patches in the tree.
   The relevant targets are macOS arm64 and Windows x86_64. Use the source
   archives here for FFmpeg and the listed dependencies.
2. The PyAV source contains scripts/ffmpeg-latest.json, scripts/fetch-vendor.py,
   .github/workflows/tests.yml and pyproject.toml. These describe how the
   vendor release is used to build the wheels for CPython.
3. OmniFrame uses the upstream PyAV wheels unmodified. See engine/requirements.txt,
   scripts/prepare.py, scripts/package.mjs and docs/开发与构建.md in the client
   source for packaging on each target. The individual component licenses apply.
''')
        for file in files:
            z.write(file, 'sources/' + file.name)
    with zipfile.ZipFile(target) as z:
        if z.testzip() is not None:
            raise RuntimeError('Corrupt source supplement')
    return target


if __name__ == '__main__':
    path = bundle(Path(os.environ.get('OMNI_ARTIFACTS', ROOT / 'build/artifacts')),
                  Path(os.environ.get('OMNI_CODEC_CACHE', SDK / 'codec-sources')))
    print(digest(path), path.name)
