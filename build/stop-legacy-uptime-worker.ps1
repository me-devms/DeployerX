param([Parameter(Mandatory)][string]$InstalledExecutable)

# InstallLocation can use an 8.3 path even when the process uses the long path.
$expected = (Get-Item -LiteralPath $InstalledExecutable -ErrorAction Stop).FullName
$sessionId = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
$workers = Get-CimInstance Win32_Process -Filter "Name='DeployerX.exe' AND SessionId=$sessionId" -ErrorAction Stop
foreach ($worker in $workers) {
    if (!$worker.ExecutablePath -or $worker.CommandLine -notmatch '(?:^|\s)"?--uptime-worker"?(?:\s|$)') { continue }
    if ($worker.CommandLine -match '(?:^|\s)"?--type(?:=|\s)') { continue }
    $image = Get-Item -LiteralPath $worker.ExecutablePath -ErrorAction SilentlyContinue
    if ($image.FullName -ne $expected) { continue }

    # Electron's GPU and utility children can also hold installation files open.
    & "$env:SystemRoot\System32\taskkill.exe" /PID $worker.ProcessId /T /F
}
