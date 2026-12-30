# Refresh only the desktop build and its installer script in a locally built Core payload.
$ErrorActionPreference = 'Stop'
$base = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $base
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$source=Join-Path $base 'release\Aegis-Desktop-Setup-x64.exe'
$work=Join-Path $env:TEMP ('AegisPack-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work|Out-Null
$zip=Join-Path $work 'payload.zip'
$out=Join-Path $work 'Aegis-Desktop-Setup-x64.exe'
$assembly=[Reflection.Assembly]::Load([IO.File]::ReadAllBytes($source))
$inputStream=$assembly.GetManifestResourceStream('AEGIS.Setup.Payload.zip')
$file=[IO.File]::Create($zip)
try{$inputStream.CopyTo($file)}finally{$file.Dispose();$inputStream.Dispose()}
$extensions=Join-Path $work 'extensions'
node installer/compile-extensions.cjs $extensions
if($LASTEXITCODE){throw 'Extension compilation failed'}
$payload=[IO.Compression.ZipFile]::Open($zip,[IO.Compression.ZipArchiveMode]::Update)
try{
 foreach($e in $payload.Entries){
  if($e.FullName -match '^(?:memory|runtime|sessions|logs|uploads|models|config)/|^workspace/(?!engines/|registry/engines.json$)|\.(?:key|pem|pfx|gguf|safetensors|sqlite)$|(^|/)\.env($|\.)'){throw "Unexpected payload entry $($e.FullName)"}
 }
 foreach($f in @(@('Aegis Desktop.exe','target\release\aegis-desktop.exe'),@('install.ps1','installer\install.ps1'))){
  $payload.GetEntry($f[0]).Delete()
  [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($payload,(Join-Path $base $f[1]),$f[0])|Out-Null
 }
 foreach($module in Get-ChildItem -LiteralPath $extensions -File -Recurse -Filter '*.js'){
  $name=$module.FullName.Substring($extensions.Length+1).Replace('\','/')
  $old=$payload.GetEntry($name)
  if($null -ne $old){$old.Delete()}
  [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($payload,$module.FullName,$name)|Out-Null
 }
 "Checked $($payload.Entries.Count) files"
}finally{$payload.Dispose()}
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /codepage:65001 /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.IO.Compression.dll /platform:x64 /optimize+ "/out:$out" /reference:System.IO.Compression.FileSystem.dll "/resource:$zip,AEGIS.Setup.Payload.zip" /win32icon:assets\aegis.ico installer\Setup.cs
if($LASTEXITCODE){throw 'Compilation failed'}
Copy-Item -LiteralPath $out -Destination $source
$hash=(Get-FileHash $source).Hash.ToLowerInvariant()
"$hash  Aegis-Desktop-Setup-x64.exe"|Set-Content "$source.sha256" -Encoding ascii
$hash
