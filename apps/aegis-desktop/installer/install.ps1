[CmdletBinding()]
param(
    [string]$InstallDir,
    [string]$WorkspacePath,
    [string]$ConfigPath,
    [ValidateSet('Standard', 'Embedded', 'Developer')][string]$InstallMode = 'Standard',
    [string]$PayloadRoot,
    [switch]$NoPath,
    [switch]$NoShortcut,
    [switch]$Uninstall,
    [switch]$Purge,
    [switch]$Help
)

$ErrorActionPreference = 'Stop'

if ($Help) {
    Write-Host 'Install AEGIS from a checkout with .\install.ps1, or run setup.exe for a per-user install.'
    Write-Host 'Use -NoPath or -NoShortcut to skip those integrations, and -Uninstall to unregister an installation.'
    return
}

if ([Environment]::OSVersion.Platform -ne 'Win32NT') { throw 'This installer requires Windows.' }
$packaged = [bool]$PayloadRoot
if (-not $InstallDir) {
    $InstallDir = if ($packaged -or $Uninstall) { Join-Path $env:LOCALAPPDATA 'AegisDesktop\Core' } else { $PSScriptRoot }
}
$installRoot = [IO.Path]::GetFullPath($InstallDir)
if (-not $WorkspacePath) { $WorkspacePath = Join-Path $installRoot 'workspace' }
if (-not $ConfigPath) { $ConfigPath = Join-Path $installRoot 'config' }
$workspaceRoot = [IO.Path]::GetFullPath($WorkspacePath)
$configRoot = [IO.Path]::GetFullPath($ConfigPath)
$marker = Join-Path $installRoot '.aegis-install.json'
$binDir = Join-Path $installRoot 'bin'
$shortcutDir = [Environment]::GetFolderPath('DesktopDirectory')
$shortcut = Join-Path $shortcutDir 'Aegis Desktop.lnk'

function Set-LauncherPath([bool]$Add) {
    $oldPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $entries = @($oldPath -split ';' | Where-Object { $_ -and $_ -ne $binDir })
    if ($Add) { $entries = @($binDir) + $entries }
    $newPath = $entries -join ';'
    if ($newPath -ne $oldPath) {
        [Environment]::SetEnvironmentVariable('Path', $newPath, 'User')
    }
}

function Get-SetupDigest([string]$FilePath) {
    $digest = [Security.Cryptography.SHA256]::Create()
    try {
        $stream = [IO.File]::OpenRead($FilePath)
        try { return [Convert]::ToBase64String($digest.ComputeHash($stream)) }
        finally { $stream.Dispose() }
    } finally { $digest.Dispose() }
}
function Assert-AppFolder {
    $resolved = (Get-Item -Force -LiteralPath $installRoot).FullName.TrimEnd('\')
    if ($resolved -ne $installRoot.TrimEnd('\') -or $resolved -eq [IO.Path]::GetPathRoot($resolved).TrimEnd('\') -or
        $resolved -in @($env:USERPROFILE,$env:LOCALAPPDATA,$env:APPDATA,$env:ProgramFiles,$env:WINDIR,$env:TEMP) -or
        (Test-Path -LiteralPath "$resolved\.git") -or !(Test-Path -LiteralPath "$resolved\apps\aegis-cli\dist\index.js" -PathType Leaf) -or
        !(Test-Path -LiteralPath "$resolved\bin\aegis.cmd" -PathType Leaf)) { throw 'Refusing an unrecognized AEGIS installation folder.' }
    for ($d=Get-Item -Force -LiteralPath $resolved; $null -ne $d; $d=$d.Parent) {
        if ($d.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Refusing a linked installation path.' }
    }
}
function Remove-AppTree([IO.DirectoryInfo]$Folder) {
    if ($Folder.FullName -ne $installRoot -and !$Folder.FullName.StartsWith($installRoot.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)) {
        throw 'Path outside the installation.'
    }
    if (!($Folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        foreach($item in $Folder.EnumerateFileSystemInfos()) {
            if($item -is [IO.DirectoryInfo]) { Remove-AppTree $item }
            else { [IO.File]::Delete($item.FullName) }
        }
    }
    [IO.Directory]::Delete($Folder.FullName,$false)
}
if ($Purge -and !$Uninstall) { throw 'Purge requires uninstall.' }
if ($Uninstall) {
    if (-not (Test-Path -LiteralPath $marker -PathType Leaf)) { throw "No AEGIS installation registered at $installRoot." }
    $registration = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
    if ($Purge) {
        Assert-AppFolder
        if (!$registration.packaged -or $registration.root -ne $installRoot -or $registration.root -ne $PSScriptRoot) {
            throw 'Purge requires a matching packaged installation marker.'
        }
        if (Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($installRoot+'\',[StringComparison]::OrdinalIgnoreCase) }) {
            throw 'Stop AEGIS and close discovery before uninstalling.'
        }
        $backupTask = & "$binDir\aegis.cmd" backup schedule --status | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0 -or !$backupTask) { throw 'Could not verify the backup schedule.' }
        if ($backupTask.registered) {
            if (!$backupTask.matchesInstallation) { throw 'Backup task belongs to another installation. Inspect it first.' }
            & "$binDir\aegis.cmd" backup schedule --remove --yes
            if ($LASTEXITCODE -ne 0) { throw 'Could not remove backup task.' }
        }
    }
    if ($registration.path -eq $true) { Set-LauncherPath $false }
    if ($registration.psobject.Properties['desktopLink'] -and $registration.desktopLink -eq 'Aegis Desktop (Core).lnk') { $shortcut = Join-Path $shortcutDir 'Aegis Desktop (Core).lnk' }
    if ($registration.shortcut -eq $true -and (Test-Path -LiteralPath $shortcut -PathType Leaf)) {
        $shell = New-Object -ComObject WScript.Shell
        if ($shell.CreateShortcut($shortcut).TargetPath -eq (Join-Path $installRoot 'Aegis Desktop.exe')) {
            Remove-Item -LiteralPath $shortcut
        }
    }
    if ($Purge) {
        Set-Location -LiteralPath (Split-Path -Parent $installRoot)
        Remove-AppTree (Get-Item -LiteralPath $installRoot)
        Write-Host "Removed AEGIS and its local data at $installRoot."
        return
    }
    Remove-Item -LiteralPath $marker
    Write-Host "AEGIS was unregistered. Application files and workspace are retained at $installRoot."
    return
}

$node = if ($packaged) { Join-Path $PayloadRoot 'bundled\node.exe' } else {
    (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
}
$nodeVersion = & $node --version
if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24) {
    throw 'Install Node.js 24 or later and add it to PATH.'
}

$registration = [ordered]@{ path = $false; shortcut = $false; packaged = $packaged; root = $installRoot }
if (Test-Path -LiteralPath $marker -PathType Leaf) {
    $previous = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
    $registration.path = $previous.path -eq $true
    $registration.shortcut = $previous.shortcut -eq $true
    if ($previous.psobject.Properties['desktopLink']) { $registration.desktopLink = $previous.desktopLink }
}

if ($packaged -and (Test-Path -LiteralPath $marker) -and !(Test-Path -LiteralPath (Join-Path $installRoot 'Aegis Desktop.exe'))) {throw 'Please choose a separate folder for Desktop.'}
if ($packaged) {
    $source = [IO.Path]::GetFullPath($PayloadRoot).TrimEnd([IO.Path]::DirectorySeparatorChar)
    if (-not (Test-Path -LiteralPath (Join-Path $source 'package.json') -PathType Leaf)) {
        throw 'Invalid AEGIS setup payload.'
    }
    if ((Test-Path -LiteralPath $installRoot) -and -not (Test-Path -LiteralPath $marker -PathType Leaf) -and
        (Get-ChildItem -LiteralPath $installRoot -Force | Select-Object -First 1)) {
        throw "Choose an empty installation directory. $installRoot has existing files."
    }
    New-Item -ItemType Directory -Force -Path $installRoot | Out-Null
    $upgrade = Test-Path -LiteralPath $marker
    if($upgrade) { Assert-AppFolder }
    $files = [IO.Directory]::GetFiles($source, '*', [IO.SearchOption]::AllDirectories)
    $done = 0
    $last = 0
    $rollback = Join-Path (Split-Path -Parent $source) 'previous'
    $changed = New-Object 'System.Collections.Generic.List[string]'
    try {
    foreach ($file in $files) {
        $done++
        $pct = [int](57 + 36 * $done / $files.Length)
        if ($pct -gt $last) { Write-Output "AEGIS_PROGRESS $pct"; $last = $pct }
        $relative = $file.Substring($source.Length + 1)
        $destination = [IO.Path]::Combine($installRoot, $relative)
        if ($relative -eq 'workspace\registry\engines.json' -and [IO.File]::Exists($destination)) { continue }
        if ($upgrade) {
            for ($parent=[IO.DirectoryInfo]::new([IO.Path]::GetDirectoryName($destination));$parent.FullName -ne $installRoot.TrimEnd('\');$parent=$parent.Parent) {
                if (!$parent -or ($parent.Exists -and ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint))) { throw "Unexpected linked folder at $relative" }
            }
            if ([IO.File]::Exists($destination)) {
                if ([IO.File]::GetAttributes($destination) -band [IO.FileAttributes]::ReparsePoint) {throw 'Linked file in update destination.'}
                # Keep explicitly enabled local GGUF dependencies on same-ABI updates.
                # Preserve only the two known relative paths, never arbitrary import lines.
                if ($relative -eq 'bundled\python\python313._pth') {
                    $priorPaths = [IO.File]::ReadAllLines($destination)
                    $newPaths = [IO.File]::ReadAllLines($file)
                    foreach ($folder in 'gguf313deps','gguf313meta') {
                        $dependency = [IO.DirectoryInfo]::new([IO.Path]::Combine([IO.Path]::GetDirectoryName($destination),$folder))
                        if ($priorPaths -contains $folder -and $newPaths -notcontains $folder -and
                            $dependency.Exists -and !($dependency.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                            $newPaths += $folder
                        }
                    }
                    [IO.File]::WriteAllLines($file,$newPaths,[Text.UTF8Encoding]::new($false))
                }
                if ([IO.FileInfo]::new($file).Length -eq [IO.FileInfo]::new($destination).Length -and
                    (Get-SetupDigest $file) -eq (Get-SetupDigest $destination)) { continue }
                $saved = Join-Path $rollback $relative
                [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($saved))
                [IO.File]::Copy($destination,$saved)
            }
            $changed.Add($relative)
        }
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination))
        [IO.File]::Copy($file, $destination, $true)
    }
    Write-Output 'AEGIS_PROGRESS 94'
    if ($upgrade) {
        & "$installRoot\bundled\node.exe" "$installRoot\apps\aegis-cli\dist\index.js" --version | Out-Null
        if ($LASTEXITCODE) {throw 'Updated CLI failed validation.'}
    }
    } catch {
        if ($upgrade) {
            foreach($rel in $changed) {
                $saved = Join-Path $rollback $rel
                $dest = Join-Path $installRoot $rel
                try {
                    if ([IO.File]::Exists($saved)) { [IO.File]::Copy($saved,$dest,$true) }
                    elseif ([IO.File]::Exists($dest)) { [IO.File]::Delete($dest) }
                } catch { Write-Warning "Unable to restore $rel" }
            }
        }
        throw
    }
} elseif ($installRoot -ne [IO.Path]::GetFullPath($PSScriptRoot)) {
    throw 'Run setup.exe to install outside the checkout.'
}

New-Item -ItemType Directory -Force -Path $workspaceRoot, $configRoot, $binDir | Out-Null
$config = Join-Path $configRoot 'runtime.json'
if (-not (Test-Path -LiteralPath $config -PathType Leaf)) {
    $template = Join-Path $installRoot 'packages\aegis-runtime\src\config\runtime.json'
    $configuration = Get-Content -LiteralPath $template -Raw | ConvertFrom-Json
    $configuration | Add-Member -NotePropertyName workspace -NotePropertyValue $workspaceRoot -Force
    $configuration | Add-Member -NotePropertyName installMode -NotePropertyValue $InstallMode -Force
    [IO.File]::WriteAllText($config, ($configuration | ConvertTo-Json -Depth 20), [Text.UTF8Encoding]::new($false))
}

$bundledRegistry = Join-Path $installRoot 'workspace\registry\engines.json'
$workspaceRegistry = Join-Path $workspaceRoot 'registry\engines.json'
if (-not (Test-Path -LiteralPath $workspaceRegistry -PathType Leaf) -and (Test-Path -LiteralPath $bundledRegistry -PathType Leaf)) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $workspaceRegistry) | Out-Null
    Copy-Item -LiteralPath $bundledRegistry -Destination $workspaceRegistry
}

Push-Location -LiteralPath $installRoot
try {
    if ($packaged) {
        $node = Join-Path $installRoot 'bundled\node.exe'
        $links = Get-Content -LiteralPath (Join-Path $source 'workspace-links.json') -Raw | ConvertFrom-Json
        foreach ($item in $links.psobject.Properties) {
            $location = Join-Path $installRoot $item.Name
            $target = Join-Path $installRoot $item.Value
            if (-not (Test-Path -LiteralPath $location)) {
                New-Item -ItemType Directory -Force -Path (Split-Path -Parent $location) | Out-Null
                New-Item -ItemType Junction -Path $location -Target $target | Out-Null
            }
        }
    } else {
        & npm.cmd ci --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed with exit code $LASTEXITCODE." }
    }

    $cli = Join-Path $installRoot 'apps\aegis-cli\dist\index.js'
    if (-not (Test-Path -LiteralPath $cli -PathType Leaf)) { throw "The CLI build is missing at $cli." }
    & $node $cli --version
    if ($LASTEXITCODE -ne 0) { throw 'The installed CLI failed its version check.' }
} finally {
    Pop-Location
}

# Format batch lines without allowing percent expansion in configured paths.
$batchWorkspace = $workspaceRoot.Replace('%', '%%')
$batchConfig = $config.Replace('%', '%%')
$batchNode = if ($packaged) { '%~dp0..\bundled\node.exe' } else { $node.Replace('%', '%%') }
@"
@echo off
setlocal
set "PATH=%~dp0..\bundled;%PATH%"
if not defined AEGIS_PYTHON set "AEGIS_PYTHON=%~dp0..\bundled\python\python.exe"
set "AEGIS_WORKSPACE_ROOT=$batchWorkspace"
set "AEGIS_CONFIG_PATH=$batchConfig"
"$batchNode" "%~dp0..\apps\aegis-cli\dist\index.js" %*
exit /b %errorlevel%
"@ | Set-Content -LiteralPath (Join-Path $binDir 'aegis.cmd') -Encoding Default

@'
@echo off
call "%~dp0aegis.cmd" agent start
if errorlevel 1 (
  pause
  exit /b 1
)
start "" "http://127.0.0.1:5001/"
'@ | Set-Content -LiteralPath (Join-Path $binDir 'open-agent.cmd') -Encoding ascii

if (-not $NoPath) {
    Set-LauncherPath $true
    $registration.path = $true
}
if (-not $NoShortcut) {
    New-Item -ItemType Directory -Force -Path $shortcutDir | Out-Null
    $shell = New-Object -ComObject WScript.Shell
    if ((Test-Path -LiteralPath $shortcut) -and $shell.CreateShortcut($shortcut).TargetPath -ne (Join-Path $installRoot 'Aegis Desktop.exe')) {
        $shortcut = Join-Path $shortcutDir 'Aegis Desktop (Core).lnk'
    }
    if ((Test-Path -LiteralPath $shortcut) -and $shell.CreateShortcut($shortcut).TargetPath -ne (Join-Path $installRoot 'Aegis Desktop.exe')) {
        throw 'Aegis Desktop shortcut names are already in use.'
    }
    $registration.desktopLink = [IO.Path]::GetFileName($shortcut)
    $link = $shell.CreateShortcut($shortcut)
    $link.TargetPath = Join-Path $installRoot 'Aegis Desktop.exe'
    $link.WorkingDirectory = $installRoot
    $link.Description = 'Start the AEGIS desktop Agent'
    $link.Save()
    $registration.shortcut = $true
}
if ($packaged) {
@"
@echo off
setlocal
if /I not "%~1"=="--purge" (
  echo To delete the entire AEGIS installation, including local models, chats, keys and settings, run aegis-uninstall --purge
  exit /b 0
)
cd /d "%TEMP%"
rem Release the batch file before PowerShell removes this folder.
(goto) 2>nul & "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\install.ps1" -InstallDir "%~dp0.." -Uninstall -Purge
"@ | Set-Content -LiteralPath (Join-Path $binDir 'aegis-uninstall.cmd') -Encoding ascii
    Write-Output 'AEGIS_PROGRESS 98'
}
$registration | ConvertTo-Json | Set-Content -LiteralPath $marker -Encoding UTF8

Write-Host "AEGIS installed at $installRoot."
Write-Host "Run 'aegis runtime find node' in a new terminal. Use 'aegis runtime start' for engine communication."
Write-Host "For local chat, install and start Ollama, then run 'ollama pull qwen2.5:0.5b'."
