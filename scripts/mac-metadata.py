"""Apply the product name and local ASAR metadata to our copy of Electron."""
from pathlib import Path
import sys, plistlib
from macholib.MachO import MachO

root = Path(sys.argv[1]) / 'Contents'
ver = sys.argv[2]
product = "万帧 OmniFrame"
bundle = "cn.omniframe.desktop"
digest = sys.argv[3]


def deployment_target(folder):
    """Electron, Python and native wheels can have different minimum OS versions."""
    targets = {}
    for file in folder.rglob('*'):
        if file.is_symlink() or not file.is_file():
            continue
        with file.open('rb') as stream:
            if stream.read(4) not in {bytes.fromhex(v) for v in ('cffaedfe', 'cafebabe', 'cafebabf')}:
                continue
        for header in MachO(str(file)).headers:
            if header.header.cputype != 0x0100000c:  # arm64
                continue
            for entry, command, _ in header.commands:
                if entry.get_cmd_name() not in ('LC_BUILD_VERSION', 'LC_VERSION_MIN_MACOSX'):
                    continue
                v = command.minos if hasattr(command, 'minos') else command.version
                targets[(v >> 16, (v >> 8) & 255, v & 255)] = file.name
    if not targets:
        raise RuntimeError('No arm64 deployment target in application')
    version = max(targets)
    target = '.'.join(map(str, version if version[2] else version[:2]))
    print('Required macOS version', target, 'including', targets[version])
    if version > (14, 0, 0):
        raise RuntimeError('An embedded dependency requires a more recent OS than macOS 14. '
                           'Rebuild with a portable Python distribution and compatible wheels.')
    return target

def update(folder, name, identifier, top=False):
    path = folder/'Info.plist'
    data=plistlib.loads(path.read_bytes())
    exe=data.get("CFBundleExecutable",folder.parent.stem)
    (folder/"MacOS"/exe).rename(folder/"MacOS"/name)
    data.update(CFBundleDisplayName=product if top else name, CFBundleName=product if top else name,
                CFBundleIdentifier=identifier, CFBundleShortVersionString=ver, CFBundleVersion=ver,
                CFBundleExecutable=name)
    if top:
        for key in list(data):
            if key.endswith("UsageDescription") or key=='NSAppTransportSecurity':
                del data[key]
        data.update(CFBundleIconFile="omniframe.icns", LSApplicationCategoryType="public.app-category.video",
                    CFBundleDevelopmentRegion="zh_CN", LSMinimumSystemVersion=deployment_target(folder),
                    ElectronAsarIntegrity={"Resources/app.asar":{"algorithm":"SHA256","hash":digest}})
    path.write_bytes(plistlib.dumps(data))

for helper in (root/'Frameworks').glob('Electron Helper*.app'):
    name=helper.stem.replace('Electron',product,1)
    suffix=name.split('(')[-1].strip(')').lower() if '(' in name else 'main'
    update(helper/'Contents',name,bundle+'.helper.'+suffix)
    helper.rename(helper.with_name(name+'.app'))
update(root,'OmniFrame',bundle,True)
