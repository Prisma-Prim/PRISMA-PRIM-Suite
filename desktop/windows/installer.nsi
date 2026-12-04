Unicode True
Name "PRISMA"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\PRISMA"
RequestExecutionLevel user
SetCompressor /SOLID lzma

Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Function .onInit
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\PRISMA"
FunctionEnd

Section "PRISMA"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "${PAYLOAD}\*"
  CreateDirectory "$SMPROGRAMS\PRISMA"
  CreateShortCut "$SMPROGRAMS\PRISMA\PRISMA.lnk" "$INSTDIR\PRISMA.exe"
  CreateShortCut "$DESKTOP\PRISMA.lnk" "$INSTDIR\PRISMA.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\PRISMA\Désinstaller PRISMA.lnk" "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\PRISMA\PRISMA.lnk"
  Delete "$SMPROGRAMS\PRISMA\Désinstaller PRISMA.lnk"
  RMDir "$SMPROGRAMS\PRISMA"
  Delete "$DESKTOP\PRISMA.lnk"
  RMDir /r "$INSTDIR\api"
  RMDir /r "$INSTDIR\desktop"
  RMDir /r "$INSTDIR\node"
  RMDir /r "$INSTDIR\postgres"
  RMDir /r "$INSTDIR\web"
  Delete "$INSTDIR\PRISMA.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
