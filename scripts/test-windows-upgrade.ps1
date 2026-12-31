# Run the real assisted NSIS installer with a tiny app and a unique install ID.
# Never use the production executable name, registry key, shortcuts or profile.
$ErrorActionPreference = 'Stop'
$name = 'DXTest' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$root = Join-Path ([IO.Path]::GetTempPath()) $name
$installed = Join-Path $root "new\$name"
$build = (Resolve-Path "$PSScriptRoot\..\build").Path
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$log = Join-Path $root 'launches.txt'

function Invoke-TestSetup([string[]]$Options) {
    $setup = Start-Process -FilePath "$root\dist\DXTest-Setup-x64.exe" -ArgumentList ($Options + "/D=$installed") -WindowStyle Hidden -PassThru
    if (!$setup.WaitForExit(45000)) {
        $setup.Kill()
        throw 'Test installer timed out.'
    }
    if ($setup.ExitCode -ne 0) {
        throw "Setup failed (exit $($setup.ExitCode))."
    }
}

function Assert-Launches([int]$Expected) {
    for ($i = 0; $i -lt 50 -and @(Get-Content $log).Count -lt $Expected; $i++) {
        Start-Sleep -Milliseconds 100
    }
    Start-Sleep -Milliseconds 500
    $lines = @(Get-Content $log)
    if ($lines.Count -ne $Expected -or ($lines | Where-Object { $_ -ne "$installed\$name.exe --updated" })) {
        throw "Expected $Expected launches from the new install, got [$lines]."
    }
}

New-Item -ItemType Directory -Path "$root\payload\resources", "$root\old", "$root\other" | Out-Null
New-Item -ItemType File -Path $log | Out-Null
try {
    # One headless app holds its executable open. The replacement records each launch.
    @"
using System;
using System.Reflection;
#if OTHER
[assembly: AssemblyProduct("Unrelated")]
#else
[assembly: AssemblyProduct("DeployerX")]
#endif
class App {
    static void Main(string[] args) {
        if (args.Length == 1 && args[0] == "--updated") {
            System.IO.File.AppendAllText(@"$log", Assembly.GetExecutingAssembly().Location + " --updated\n");
        } else {
            System.Threading.Thread.Sleep(60000);
        }
    }
}
"@ | Set-Content "$root\App.cs"
    & $compiler /nologo /target:winexe "/out:$root\payload\$name.exe" "$root\App.cs"
    if ($LASTEXITCODE) { throw 'Could not compile test application.' }
    Copy-Item "$root\payload\$name.exe" "$root\old"
    & $compiler /nologo /target:winexe /define:OTHER "/out:$root\other\$name.exe" "$root\App.cs"
    if ($LASTEXITCODE) { throw 'Could not compile unrelated application.' }
    $config = @{
        name = $name.ToLowerInvariant()
        version = '1.0.1'
        description = 'Windows upgrade test'
        author = 'DeployerX'
        build = @{
            appId = "test.deployerx.$name"
            productName = $name
            electronVersion = '43.3.0'
            directories = @{ buildResources = $build }
            nsis = @{
                oneClick = $false
                allowToChangeInstallationDirectory = $true
                createDesktopShortcut = $false
                createStartMenuShortcut = $false
                artifactName = 'DXTest-Setup-x64.exe'
            }
        }
    }
    $config | ConvertTo-Json -Depth 8 | Set-Content "$root\package.json" -Encoding ASCII
    npm exec --yes --package electron-builder@24.13.3 -- electron-builder --projectDir "$root" --win nsis --x64 --prepackaged "$root\payload" --publish never
    if ($LASTEXITCODE) { throw 'Failed to build test installer.' }

    $old = Start-Process "$root\old\$name.exe" -ArgumentList '--mcp-autostart' -WindowStyle Hidden -PassThru
    $worker = Start-Process "$root\old\$name.exe" -ArgumentList '--uptime-worker' -WindowStyle Hidden -PassThru
    $other = Start-Process "$root\other\$name.exe" -WindowStyle Hidden -PassThru
    Invoke-TestSetup @('/S', '/currentuser')
    if (!$old.HasExited -or !$worker.HasExited -or $other.HasExited) { throw 'Incorrect process selection.' }
    Assert-Launches 1
    $other.Kill()
    Invoke-TestSetup @('/S', '/currentuser')
    Assert-Launches 2
    Invoke-TestSetup @('/S', '/currentuser', '--updated', '--force-run')
    Assert-Launches 3
    # Match quitAndInstall(false, true), skipping the install-mode page.
    Invoke-TestSetup @('--currentuser', '--updated', '--force-run')
    Assert-Launches 4
    Write-Output 'Verified background shutdown, product filtering, reinstall and updater relaunch.'
} finally {
    foreach ($process in @($old, $worker, $other)) {
        if ($process -and !$process.HasExited) { $process.Kill() }
    }
    $uninstaller = "$installed\Uninstall $name.exe"
    if (Test-Path -LiteralPath $uninstaller) {
        Start-Process -FilePath $uninstaller -ArgumentList '/S /currentuser' -WindowStyle Hidden -Wait
    }
    foreach ($dir in @($root, "$env:LOCALAPPDATA\$name-updater")) {
        if (Test-Path -LiteralPath $dir) {
            $target = (Resolve-Path -LiteralPath $dir).Path
            if ($target -eq $dir -and (Split-Path -Leaf $target) -in @($name, "$name-updater")) {
                Remove-Item -LiteralPath $target -Recurse -Force
            }
        }
    }
}
