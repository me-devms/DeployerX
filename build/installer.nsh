!ifndef BUILD_UNINSTALLER
; The assisted installer skips customCheckAppRunning in the elevated inner
; process. Run a section before electron-builder's install section instead.
; This leaves the app alone if the user cancels the directory picker.
!macro customCheckAppRunning
!macroend

!macro customHeader
  Var restartDeployerX
  Section "-Close DeployerX"
    ; The outer silent installer still needs to elevate for a machine upgrade.
    ${If} ${Silent}
    ${AndIf} $hasPerMachineInstallation == "1"
    ${AndIfNot} ${UAC_IsAdmin}
      Return
    ${EndIf}

    ${If} ${isUpdated}
    ${OrIf} $perUserInstallationFolder != ""
    ${OrIf} $perMachineInstallationFolder != ""
    ${OrIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      StrCpy $restartDeployerX 1
    ${EndIf}

    ; Avoid a PowerShell dependency on machines where the app is already closed.
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
    ${If} $R0 == 603 ; process not found
      Return
    ${EndIf}
    InitPluginsDir
    File "/oname=$PLUGINSDIR\close-deployerx.ps1" "${BUILD_RESOURCES_DIR}\close-deployerx.ps1"
    ; NSIS is 32-bit. Use native PowerShell to inspect 64-bit process images.
    StrCpy $R1 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
    retryClose:
    nsExec::ExecToLog /TIMEOUT=20000 '"$R1" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\close-deployerx.ps1" "${PRODUCT_FILENAME}"'
    Pop $R0
    ${If} $R0 == 10
      StrCpy $restartDeployerX 1
    ${ElseIf} $R0 != 0
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Setup could not close DeployerX. Quit DeployerX from the system tray, then retry." /SD IDCANCEL IDRETRY retryClose
      SetErrorLevel 2
      Abort
    ${EndIf}
  SectionEnd
!macroend

; Runs after extraction and shortcut creation. Launch the actual new file as
; the desktop user, then skip both the Run checkbox and the /S --force-run path.
!macro customInstall
  ${If} $restartDeployerX == 1
    HideWindow
    ${StdUtils.ExecShellAsUser} $0 "$appExe" "open" "--updated"
    !insertmacro quitSuccess
  ${EndIf}
!macroend
!endif
