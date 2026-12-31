param([Parameter(Mandatory)][string]$ExecutableName)

# A tray-only copy can own the single-instance lock even after its install
# registration is gone. Check the product in this Windows session, not a path.
$ErrorActionPreference = 'Stop'
$sessionId = [Diagnostics.Process]::GetCurrentProcess().SessionId

function Get-DeployerXProcess {
    foreach ($process in [Diagnostics.Process]::GetProcessesByName($ExecutableName)) {
        try {
            if ($process.SessionId -ne $sessionId -or $process.HasExited) { continue }
            $product = $process.MainModule.FileVersionInfo.ProductName
            if (!$product) { throw "Cannot identify process $($process.Id)." }
            if ($product -eq 'DeployerX') { $process }
        } catch {
            # Electron helpers can exit while the process list is being read.
            if (!$process.HasExited) { throw }
        }
    }
}

$running = @(Get-DeployerXProcess)
if (!$running.Count) { exit 0 }

# Allow an in-app update already quitting to finish. Older windows hide on
# close, and headless MCP and uptime workers have no window at all.
foreach ($process in $running) {
    if (!$process.HasExited) { [void]$process.CloseMainWindow() }
}
$timer = [Diagnostics.Stopwatch]::StartNew()
do {
    Start-Sleep -Milliseconds 150
    $running = @(Get-DeployerXProcess)
    if (!$running.Count) { exit 10 }
    if ($timer.Elapsed.TotalSeconds -ge 2) {
        foreach ($process in $running) {
            try {
                if (!$process.HasExited) { $process.Kill() }
            } catch {
                if (!$process.HasExited) { throw }
            }
        }
    }
} while ($timer.Elapsed.TotalSeconds -lt 10)

throw 'Timed out waiting for DeployerX to release the installation.'
