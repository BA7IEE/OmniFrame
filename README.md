# 万帧 OmniFrame

在 Windows 和 macOS 上整理本地录像。先看按时间排列的动态抓拍，点一张，回到原片核对前后经过。

[下载好友测试版](https://github.com/BA7IEE/OmniFrame/releases/tag/v0.2.1-beta.1) · [使用手册](docs/使用手册.md) · [开发与构建](docs/开发与构建.md) · [公开实拍用例](tests/SOURCES.md) · [云端构建记录](https://github.com/BA7IEE/OmniFrame/actions/workflows/desktop.yml)

**0.2.1 离线授权版**　支持 Windows x64 和 Apple 芯片 Mac。打开官方包，复制机器码，联系激活页上的微信申请有到期日的注册码。一台电脑一份授权，离线核验。在设置里查看期限、续期。不要公开发送机器码、注册码或录像。

**旧版 Windows 读不到机器码时**，先完全退出万帧，把下方免安装 ZIP 完整解压到新文件夹，运行里面的 `OmniFrame.exe`，确认左上角显示 v0.2.1。首次使用时如果系统标识仍不可读，软件会自动尝试生成备用码。照常复制申请授权即可。已有授权不会自动换码，点「重新检查」可以重新读取。

| 电脑 | 推荐下载 | 备用下载 |
| --- | --- | --- |
| Windows x64 | [安装版](https://github.com/BA7IEE/OmniFrame/releases/download/v0.2.1-beta.1/OmniFrame-0.2.1-win-x64-setup.exe) | [免安装 ZIP](https://github.com/BA7IEE/OmniFrame/releases/download/v0.2.1-beta.1/OmniFrame-0.2.1-win-x64.zip) |
| Apple 芯片 Mac，macOS 14 或更高 | [拖放安装 DMG](https://github.com/BA7IEE/OmniFrame/releases/download/v0.2.1-beta.1/OmniFrame-0.2.1-mac-arm64.dmg) | [应用 ZIP](https://github.com/BA7IEE/OmniFrame/releases/download/v0.2.1-beta.1/OmniFrame-0.2.1-mac-arm64.zip) |

只需下一个文件，内含识别模型。[核对文件校验值](https://github.com/BA7IEE/OmniFrame/releases/download/v0.2.1-beta.1/SHA256SUMS.txt)。测试版还没有 Windows 商业签名或 Apple 开发者签名与公证。系统安全策略可能限制打开。遇到恶意软件、文件损坏或单位策略提示，请停下并反馈。初次试用请用不敏感、获准使用的短视频。

## 这次想找什么？

- **找人**　看画面里移动的人，包括能辨认出人的骑行片段。
- **找车**　看自行车、摩托车、汽车、公交车、卡车和类型不确定的两轮车。也能只勾选几类。
- **随时切换**　每次分析都会保留各类结果，换目标不用重跑。骑行者可以同时出现在找人和找车里。

支持单个文件、文件夹和拖放导入。可边分析边看、暂停续接、按时间和画面区域筛选、逐帧回看、标重点、写备注、手动补记及导出图片、片段和清单。原片只读。分析与复查记录留在本机。

**识别边界**　适合固定机位。静止、短暂出现、远处、逆光、遮挡和画面抖动都可能造成遗漏或误报。没有抓拍也要核对重要时段。软件不识别人员身份。请妥善保管原片、复查记录和导出内容。

## 项目

界面使用 Electron、React 和 TypeScript。本地分析进程用 PyAV 读取画面，用 RF-DETR Nano 和 ONNX Runtime 找出物体，再根据位置变化及图像变化筛选移动片段。SQLite 保存任务和复查记录。

构建时需要联网获取依赖和[公开检测模型](resources/MODEL.md)。打包后模型随应用提供，分析无须联网。云端测试使用[公开实拍录像](tests/SOURCES.md)和自动生成的对照样片，切勿向公开仓库、议题或构建日志上传实际录像和抓拍。

[组件说明](resources/NOTICE.txt) · [问题反馈与隐私](SECURITY.md)
