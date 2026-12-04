Unicode True
Name "PRISMA"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\PRISMA"
RequestExecutionLevel user
SetCompressor /SOLID lzma

Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

!macro RefuseWhileRunning
  System::Call 'kernel32::OpenMutexW(i 0x00100000, i 0, w "Local\PRISMA-Desktop-Active") p .r0'
  StrCmp $0 0 can_continue
  System::Call 'kernel32::CloseHandle(p r0)'
  MessageBox MB_OK|MB_ICONEXCLAMATION "Ferme PRISMA avant de continuer." /SD IDOK
  Abort
  can_continue:
!macroend

Function .onInit
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\PRISMA"
  !insertmacro RefuseWhileRunning
FunctionEnd

Function un.onInit
  StrCmp $INSTDIR "$LOCALAPPDATA\Programs\PRISMA" valid_path
  Abort
  valid_path:
  !insertmacro RefuseWhileRunning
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
  RMDir /r "$INSTDIR\scanner"
  RMDir /r "$INSTDIR\web"
  Delete "$INSTDIR\PRISMA.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
