; The setup of KOVAX. Built by tools/build.mjs, which passes VERSION, APP (the finished program folder), OUT and SIZE,
; and writes files.nsh: the exact list of what goes in, and so of what the uninstaller takes out again.
Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
!include MUI2.nsh
!include LogicLib.nsh
!include WinVer.nsh
!include x64.nsh
!include FileFunc.nsh
!include files.nsh

!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\KOVAX"
Name "KOVAX"
Caption "KOVAX ${VERSION} Setup"
BrandingText "KOVAX ${VERSION}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\KOVAX"
InstallDirRegKey HKCU "Software\KOVAX" "Folder"
ShowInstDetails nevershow
ShowUninstDetails nevershow
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "KOVAX"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey FileDescription "KOVAX Setup"
VIAddVersionKey CompanyName "SunsetX"
VIAddVersionKey LegalCopyright "SunsetX"

!define MUI_ICON "..\assets\kovax.ico"
!define MUI_UNICON "..\assets\kovax.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "KOVAX ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Independent Windows performance runner, made by SunsetX.$\r$\n$\r$\nThis installs KOVAX for you only, without administrator rights. The engine, about 500 MB, is downloaded inside KOVAX when you press Set up.$\r$\n$\r$\nYou need your own copy of the game."
!define MUI_FINISHPAGE_RUN "$INSTDIR\KOVAX.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Start KOVAX"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Var Update

; a running KOVAX keeps its files in use. Opening one of them for writing says so
!macro Closed un
Function ${un}Closed
  StrCpy $4 0
  again:
  ${If} ${FileExists} "$INSTDIR\KOVAX.exe"
    ClearErrors
    FileOpen $0 "$INSTDIR\KOVAX.exe" a
    ${If} ${Errors}
      ${If} ${Silent}
        ; an update from inside KOVAX: it is just closing, so it gets half a minute
        ${If} $Update == "yes"
        ${AndIf} $4 < 60
          IntOp $4 $4 + 1
          Sleep 500
          ; something of it is stuck: it is closed. The game itself runs under another name
          ${If} $4 == 20
          ${OrIf} $4 == 40
            nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM KOVAX.exe'
            Pop $5
          ${EndIf}
          Goto again
        ${EndIf}
        SetErrorLevel 4
        Abort
      ${EndIf}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "KOVAX is still open. Close it, then press Retry." IDRETRY again
      SetErrorLevel 4
      Abort
    ${EndIf}
    FileClose $0
  ${EndIf}
FunctionEnd
!macroend
!insertmacro Closed ""
!insertmacro Closed "un."

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP|MB_OK "KOVAX needs 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP|MB_OK "KOVAX needs Windows 10 or 11." /SD IDOK
    Abort
  ${EndIf}
  ${GetParameters} $2
  ClearErrors
  ${GetOptions} $2 "/UPDATE" $3
  ${IfNot} ${Errors}
    StrCpy $Update "yes"
  ${EndIf}
FunctionEnd

; Update in KOVAX: it opens again when this is done, and says whether it went well
Function .onInstSuccess
  ${If} $Update == "yes"
    SetOutPath "$INSTDIR"
    Exec '"$INSTDIR\KOVAX.exe" --updated'
  ${EndIf}
FunctionEnd
Function .onInstFailed
  ; the version from before goes back to its place
  ${If} ${FileExists} "$INSTDIR\KOVAX.old"
    SetOutPath "$TEMP"
    Delete "$INSTDIR\KOVAX.exe"
    Rename "$INSTDIR\KOVAX.old" "$INSTDIR\KOVAX.exe"
    RMDir /r "$INSTDIR\resources"
    Rename "$INSTDIR\resources.old" "$INSTDIR\resources"
  ${EndIf}
  ${If} $Update == "yes"
    SetOutPath "$INSTDIR"
    Exec '"$INSTDIR\KOVAX.exe" --update-failed'
  ${EndIf}
FunctionEnd

Section "KOVAX"
  Call Closed
  ; an update: what the last version put here steps aside, and only goes when the new one is in
  ${If} ${FileExists} "$INSTDIR\Uninstall KOVAX.exe"
    RMDir /r "$INSTDIR\resources.old"
    Delete "$INSTDIR\KOVAX.old"
    Rename "$INSTDIR\resources" "$INSTDIR\resources.old"
    Rename "$INSTDIR\KOVAX.exe" "$INSTDIR\KOVAX.old"
  ${EndIf}
  ClearErrors
  !insertmacro PutFiles
  ${If} ${Errors}
    SetErrorLevel 5
    Abort
  ${EndIf}
  RMDir /r "$INSTDIR\resources.old"
  Delete "$INSTDIR\KOVAX.old"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall KOVAX.exe"
  CreateShortcut "$SMPROGRAMS\KOVAX.lnk" "$INSTDIR\KOVAX.exe"
  CreateShortcut "$DESKTOP\KOVAX.lnk" "$INSTDIR\KOVAX.exe"
  CreateShortcut "$SMPROGRAMS\Play GTA VI.lnk" "$INSTDIR\KOVAX.exe" "--play"
  WriteRegStr HKCU "Software\KOVAX" "Folder" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayName" "KOVAX"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "SunsetX"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\KOVAX.exe"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall KOVAX.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall KOVAX.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZE}
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

; Without a question (/S) the engine, settings and saves stay, unless /ALL is given
Section "Uninstall"
  Call un.Closed
  StrCpy $1 "no"
  ${GetParameters} $2
  ClearErrors
  ${GetOptions} $2 "/ALL" $3
  ${IfNot} ${Errors}
    StrCpy $1 "yes"
  ${Else}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also remove the engine, shaders and settings?$\r$\n$\r$\nYour game saves and save backups are copied to Documents first. Press No to keep everything for a later install." /SD IDNO IDNO stay
    StrCpy $1 "yes"
    stay:
  ${EndIf}
  ${If} $1 == "yes"
    ExecWait '"$INSTDIR\KOVAX.exe" --remove-all' $0
    Sleep 300
    RMDir /r "$TEMP\kovax-bye"
    ${If} $0 == 4
      MessageBox MB_ICONSTOP|MB_OK "The game is still open, so nothing was removed. Close it and try again." /SD IDOK
      SetErrorLevel 4
      Abort
    ${ElseIf} $0 != 0
      MessageBox MB_YESNO|MB_ICONEXCLAMATION "Some files could not be removed, so your saves and the engine were left where they are. Remove the program anyway?" /SD IDNO IDYES go
      SetErrorLevel 1
      Abort
      go:
    ${Else}
      ; settings and logs of the program itself. Backups of saves were moved out by the step before
      ${IfNot} ${FileExists} "$APPDATA\KOVAX\save-backups\*.zip"
        RMDir /r "$APPDATA\KOVAX"
      ${EndIf}
    ${EndIf}
  ${EndIf}
  SetOutPath "$TEMP"
  !insertmacro TakeFiles
  Delete "$INSTDIR\Uninstall KOVAX.exe"
  ; only if nothing else is in there
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\KOVAX.lnk"
  Delete "$DESKTOP\KOVAX.lnk"
  Delete "$SMPROGRAMS\Play GTA VI.lnk"
  Delete "$DESKTOP\Play GTA VI.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "KOVAX.Runner"
  DeleteRegKey HKCU "${KEY}"
  DeleteRegKey HKCU "Software\KOVAX"
SectionEnd
