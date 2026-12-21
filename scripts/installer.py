"""Create a native installer from a tested, locked client. Never pick up the whole release folder."""
from pathlib import Path, PureWindowsPath
import argparse
import json
import os
import plistlib
import re
import subprocess
import sys
import tempfile
import time
import zipfile

from prepare import ROOT, BUILD, SDK, ensure, digest

PRODUCT = '万帧 OmniFrame'
VERSION = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
if not re.fullmatch(r'\d+\.\d+\.\d+', VERSION):
    raise ValueError('Installer needs a numeric release version')
STAGE = Path(os.environ.get('OMNI_OUT', ROOT / 'release')).resolve()
OUTPUT = Path(os.environ.get('OMNI_ARTIFACTS', BUILD / 'artifacts')).resolve()
NSIS = 'nsis-3.13'
NSIS_SHA = 'ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8'


def execute(*cmd, **options):
    subprocess.run(cmd, check=True, **options)


def check_shipping(exe):
    execute('node', 'tests/locked.mjs', cwd=ROOT,
            env={**os.environ, 'OMNI_TEST_EXECUTABLE': str(exe)}, timeout=100)


def ready(stage, app):
    if not app.is_file():
        raise RuntimeError('Create the official client first')
    standard = STAGE / '.staging' / 'app.asar'
    if digest(app) != digest(standard):
        raise RuntimeError('Unexpected client archive')
    verifier = (ROOT / 'resources/verification.txt').read_text(encoding='utf-8').strip().encode()
    if verifier not in app.read_bytes():
        raise RuntimeError('Refusing to distribute an integration package')
    for file in stage.rglob('*'):
        if file.suffix.lower() in {'.mp4', '.avi', '.mkv', '.webm', '.mov', '.m4v', '.sqlite', '.db',
                                 '.ndjson', '.oflicense', '.ofvault', '.pem', '.key', '.der', '.env'} or \
                file.name.lower() in {'activation.json', 'authority.dat'}:
            raise RuntimeError('Unexpected data inside client')


def build_mac(output, exercise):
    import dmgbuild
    bundle = STAGE / (PRODUCT + '.app')
    archive = Path('Contents/Resources/app.asar')
    ready(bundle, bundle / archive)
    execute('codesign', '--verify', '--strict', '--deep', bundle)
    info = plistlib.loads((bundle / 'Contents/Info.plist').read_bytes())
    if info['LSMinimumSystemVersion'] != '14.0' or info['CFBundleShortVersionString'] != VERSION:
        raise RuntimeError('Check the stated macOS compatibility and version before building a disk image')
    dmgbuild.build_dmg(str(output), PRODUCT, settings={
        'format': 'UDZO',
        'files': [str(bundle)],
        'symlinks': {'Applications': '/Applications'},
        'window_rect': ((160, 160), (640, 240)),
        'background': 'builtin-arrow',
        'icon_locations': {bundle.name: (145, 106), 'Applications': (495, 106)},
        'icon': str(BUILD / 'omniframe.icns'),
        'icon_size': 108,
        'text_size': 13,
    })
    execute('hdiutil', 'verify', '-quiet', output)
    with tempfile.TemporaryDirectory(prefix='of-mount-') as temp:
        mount = Path(temp)
        execute('hdiutil', 'attach', '-readonly', '-nobrowse', '-quiet', '-mountpoint', mount, output)
        try:
            copy = mount / bundle.name
            if os.readlink(mount / 'Applications') != '/Applications' or not (mount / '.DS_Store').exists():
                raise RuntimeError('The drag-and-drop view is incomplete')
            execute('codesign', '--verify', '--strict', '--deep', copy)
            if digest(copy / archive) != digest(bundle / archive):
                raise RuntimeError('Disk image does not match the tested app')
            if exercise:
                check_shipping(copy / 'Contents/MacOS/OmniFrame')
            print('Verified read-only DMG, Applications link, version, signature and ASAR.')
        finally:
            for attempt in range(5):
                if subprocess.run(['hdiutil', 'detach', '-quiet', mount]).returncode == 0:
                    break
                time.sleep(2)
            else:
                raise RuntimeError('Unable to unmount test image')


def manifests(base, work):
    files = sorted(path.relative_to(base) for path in base.rglob('*') if path.is_file())
    if not files or any(re.search(r'["$*\r\n?]', str(p)) or (base / p).is_symlink() for p in files):
        raise RuntimeError('Unsafe path in Windows payload')
    install, remove, folders = [], [], set()
    current = None
    for path in files:
        if path.parent != current:
            current = path.parent
            install.append(f'SetOutPath "$INSTDIR\\{PureWindowsPath(current)}"')
        install.append(f'File "${{SOURCE}}\\{PureWindowsPath(path)}"')
        if path.name != 'OmniFrame.exe' or path.parent != Path('.'):
            remove.append(f'Delete "$INSTDIR\\{PureWindowsPath(path)}"')
        folders.update(p for p in path.parents if p != Path('.'))
    for path in sorted(folders, key=lambda p: (-len(p.parts), str(p))):
        remove.append(f'RMDir "$INSTDIR\\{PureWindowsPath(path)}"')
    for name, lines in (('install', install), ('uninstall', remove)):
        (work / f'{name}.nsh').write_text('\n'.join(lines) + '\n', encoding='utf-8-sig')
    return files


def check_install(output, base, files):
    # Never install into a developer's profile. This test runs only on a fresh hosted Windows VM.
    if os.getenv('GITHUB_ACTIONS') != 'true' or os.getenv('OMNI_RUNNER_ENVIRONMENT') != 'github-hosted':
        raise RuntimeError('Unattended install/uninstall is restricted to a hosted runner')
    root = Path(os.environ['LOCALAPPDATA']) / 'Programs/OmniFrame'
    if root.exists():
        raise RuntimeError('Expected an unused installation path')
    execute(output, '/S', timeout=180)
    start = Path(os.environ['APPDATA']) / 'Microsoft/Windows/Start Menu/Programs' / (PRODUCT + '.lnk')
    uninstaller = root / 'Uninstall.exe'
    if not start.exists() or not uninstaller.is_file():
        raise RuntimeError('Missing Start menu link or uninstaller')
    for path in files:
        if digest(base / path) != digest(root / path):
            raise RuntimeError('Installed file mismatch: ' + str(path))
    print(f'Checked all {len(files)} installed files.', flush=True)
    check_shipping(root / 'OmniFrame.exe')
    # Documents saved alongside the program must survive. Only the manifest can be removed.
    sentinel = root / '请保留这份文件.txt'
    sentinel.write_text('keep', encoding='utf8')
    execute(uninstaller, '/S', timeout=90)
    for _ in range(120):
        if not uninstaller.exists() and not start.exists() and not (root / 'OmniFrame.exe').exists():
            break
        time.sleep(.5)
    if sentinel.read_text(encoding='utf8') != 'keep' or start.exists() or uninstaller.exists() or \
            any((root / f).exists() for f in files):
        raise RuntimeError('Incomplete or over-broad uninstall')
    print('Uninstall removed the installed files and shortcut and preserved the extra document.')


def build_win(output, exercise):
    if sys.platform != 'win32':
        raise RuntimeError('Use the native Windows builder')
    base = STAGE / 'OmniFrame-Windows-x64'
    ready(base, base / 'resources/app.asar')
    archive = SDK / (NSIS + '.zip')
    url = 'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.13/' + archive.name
    ensure(url, archive, NSIS_SHA)
    with tempfile.TemporaryDirectory(dir=BUILD) as temp:
        work = Path(temp)
        with zipfile.ZipFile(archive) as zip_file:
            zip_file.extractall(work)
        files = manifests(base, work)
        defines = {
            'SOURCE': base,
            'OUTPUT': output,
            'VERSION': VERSION,
            'ICON': BUILD / 'omniframe.ico',
            'PAYLOAD': work / 'install.nsh',
            'REMOVAL': work / 'uninstall.nsh',
            'SIZE_KB': sum((base / p).stat().st_size for p in files) // 1024,
        }
        execute(work / NSIS / 'makensis.exe', '/V2', '/INPUTCHARSET', 'UTF8',
                *(f'/D{k}={v}' for k, v in defines.items()), ROOT / 'scripts/installer.nsi', timeout=320)
    if exercise:
        check_install(output, base, files)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('target', choices=['mac', 'win'])
    parser.add_argument('--exercise', action='store_true')
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    filename = 'mac-arm64.dmg' if args.target == 'mac' else 'win-x64-setup.exe'
    path = OUTPUT / f'OmniFrame-{VERSION}-{filename}'
    if path.exists():
        raise RuntimeError('Choose an empty OMNI_ARTIFACTS directory first')
    (build_mac if args.target == 'mac' else build_win)(path, args.exercise)
    line = f'{digest(path)}  {path.name}'
    path.with_name(path.name + '.sha256').write_text(line + '\n', encoding='ascii')
    print(line)


if __name__ == '__main__':
    main()
