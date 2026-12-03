; electron-builder calls customInit in both the outer installer and its elevated
; instance, before checking for running apps or invoking an older uninstaller.
!macro stopLegacyWorker hive
  ReadRegStr $R0 ${hive} "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ${If} $R0 != ""
  ${AndIf} ${FileExists} "$R0\${APP_EXECUTABLE_FILENAME}"
    InitPluginsDir
    File "/oname=$PLUGINSDIR\stop-legacy-uptime-worker.ps1" "${BUILD_RESOURCES_DIR}\stop-legacy-uptime-worker.ps1"
    nsExec::ExecToLog /TIMEOUT=15000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\stop-legacy-uptime-worker.ps1" "$R0\${APP_EXECUTABLE_FILENAME}"'
    Pop $R0
  ${EndIf}
!macroend

!macro customInit
  Push $R0
  !insertmacro stopLegacyWorker HKCU
  !insertmacro stopLegacyWorker HKLM
  Pop $R0
!macroend
