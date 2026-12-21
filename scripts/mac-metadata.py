"""Apply the product name and local ASAR metadata to our copy of Electron."""
from pathlib import Path
import sys, plistlib

root = Path(sys.argv[1]) / 'Contents'
ver = sys.argv[2]
product = "万帧 OmniFrame"
bundle = "cn.omniframe.desktop"
digest = sys.argv[3]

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
                    CFBundleDevelopmentRegion="zh_CN",
                    ElectronAsarIntegrity={"Resources/app.asar":{"algorithm":"SHA256","hash":digest}})
    path.write_bytes(plistlib.dumps(data))

for helper in (root/'Frameworks').glob('Electron Helper*.app'):
    name=helper.stem.replace('Electron',product,1)
    suffix=name.split('(')[-1].strip(')').lower() if '(' in name else 'main'
    update(helper/'Contents',name,bundle+'.helper.'+suffix)
    helper.rename(helper.with_name(name+'.app'))
update(root,'OmniFrame',bundle,True)
