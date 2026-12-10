param([string]$ReportPath = 'docs/audit/final-regression.tap')

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$report = [IO.Path]::GetFullPath($ReportPath, $repo)
$tempParent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$root = Join-Path $tempParent ('aegis-regression-' + [guid]::NewGuid())
$previousWorkspace = $env:AEGIS_WORKSPACE_ROOT
New-Item -ItemType Directory $root | Out-Null
try {
    $env:AEGIS_WORKSPACE_ROOT = Join-Path $root 'workspace'
    $testFiles = (Get-ChildItem -LiteralPath (Join-Path $repo 'tests') -Recurse -Filter '*.test.ts').FullName
    $loader = ([uri](Join-Path $repo 'node_modules/tsx/dist/loader.mjs')).AbsoluteUri
    Push-Location -LiteralPath $root
    try {
        node --import $loader --test --test-force-exit --test-timeout=15000 --test-concurrency=1 --test-reporter=tap --test-reporter-destination=$report @testFiles
        $result = $LASTEXITCODE
    } finally {
        Pop-Location
    }
} finally {
    $env:AEGIS_WORKSPACE_ROOT = $previousWorkspace
    $resolvedRoot = (Resolve-Path -LiteralPath $root).Path
    if ([IO.Path]::GetDirectoryName($resolvedRoot) -eq $tempParent.TrimEnd([IO.Path]::DirectorySeparatorChar)) {
        Remove-Item -LiteralPath $resolvedRoot -Recurse -Force
    }
}
exit $result
