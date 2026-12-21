; Unicode per-user installer. The build generates the exact payload & removal manifests.
Unicode true
RequestExecutionLevel user
ManifestDPIAware true
!include "MUI2.nsh"
!include "x64.nsh"

!define PRODUCT "万帧 OmniFrame"
!define HOME "$LOCALAPPDATA\Programs\OmniFrame"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\OmniFrame"
Name "${PRODUCT}"
OutFile "${OUTPUT}"
InstallDir "${HOME}"
BrandingText "${PRODUCT}  ${VERSION}"
SetCompressor zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${PRODUCT}"
VIAddVersionKey "CompanyName" "OmniFrame"
VIAddVersionKey "FileDescription" "万帧离线录像检索工具安装程序"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "OmniFrame"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_WELCOMEPAGE_TITLE "安装万帧 OmniFrame"
!define MUI_WELCOMEPAGE_TEXT "将万帧和识别模型安装到当前用户的电脑上。无需单独下载模型。$\r$\n$\r$\n首次打开请复制机器码，向授权方申请限期注册码。请勿发送录像或抓拍。$\r$\n$\r$\n安装位置$\r$\n$INSTDIR"
!define MUI_WELCOMEPAGE_BUTTON "安装(&I)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "万帧已安装"
!define MUI_FINISHPAGE_TEXT "可从开始菜单或桌面打开万帧。$\r$\n$\r$\n建议先用一小段已知有人车经过的录像试用。重要时段仍要核对原片。"
!define MUI_FINISHPAGE_RUN "$INSTDIR\OmniFrame.exe"
!define MUI_FINISHPAGE_RUN_TEXT "打开万帧"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "卸载万帧前请退出应用。原片、导出文件、授权和任务记录将会保留。要清除任务，请先在应用里操作。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Function .onInit
  SetShellVarContext current
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "请使用 64 位 Windows。" /SD IDOK
    Abort
  ${EndIf}
  StrCpy $INSTDIR "${HOME}"
  IfFileExists "$INSTDIR\*.*" 0 empty
    MessageBox MB_ICONSTOP "安装目录已有文件。请先退出万帧并卸载旧版。任务和授权会保留。如果目录仍有其他文件，请先妥善保存。" /SD IDOK
    Abort
  empty:
FunctionEnd

Function un.onInit
  SetShellVarContext current
  StrCmp $INSTDIR "${HOME}" +2 0
    Abort
FunctionEnd

Section
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  !include "${PAYLOAD}"
  SetOutPath "$INSTDIR"
  CreateShortcut "$SMPROGRAMS\${PRODUCT}.lnk" "$INSTDIR\OmniFrame.exe"
  CreateShortcut "$DESKTOP\${PRODUCT}.lnk" "$INSTDIR\OmniFrame.exe"
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "${PRODUCT}"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "Publisher" "OmniFrame"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" '"$INSTDIR\OmniFrame.exe",0'
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${REGKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${REGKEY}" "EstimatedSize" ${SIZE_KB}
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetOutPath "$TEMP"
  ClearErrors
  Delete "$INSTDIR\OmniFrame.exe"
  IfErrors 0 closed
    MessageBox MB_ICONSTOP "请退出正在运行的万帧，再重新卸载。" /SD IDOK
    Abort
  closed:
  !include "${REMOVAL}"
  Delete "$SMPROGRAMS\${PRODUCT}.lnk"
  Delete "$DESKTOP\${PRODUCT}.lnk"
  DeleteRegKey HKCU "${REGKEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
