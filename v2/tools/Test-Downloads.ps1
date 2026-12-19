#requires -Version 7.2
[CmdletBinding()]
param([switch]$DirectRelease)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$expected=Join-Path $repo 'build/msgsync/release'
$RunId=[guid]::NewGuid().ToString('N')
$out=Join-Path $repo ('build/msgsync/downloads-'+$RunId)
[void][IO.Directory]::CreateDirectory($out)
$version='2.0.0'
$base="https://github.com/121103qwq/MsgDock/releases/download/v$version/"
$names=@("SHA256SUMS-v$version.txt","MsgSync-Android-v$version.apk","MsgSync-Windows-v$version.exe")
function Receive-MsgSyncAsset([string]$Uri,[string]$File) {
    $code=& curl.exe --proto '=https' --proto-redir '=https' --location --silent --show-error --fail --retry 2 --connect-timeout 18 --max-time 300 --output $File --write-out '%{http_code}' -- $Uri
    if ($LASTEXITCODE -ne 0 -or $code -ne '200') {throw "Download failed ($code) at $Uri"}
}
if (!$DirectRelease) {
    $homepage=Join-Path $out 'index.html'
    Receive-MsgSyncAsset 'https://msgsync.top/' $homepage
    $html=Get-Content -Raw -LiteralPath $homepage
    if (!$html.Contains('id="downloads"')) {throw 'No download section on the website'}
    $links=@([regex]::Matches($html,'href="([^"]+)"') | ForEach-Object { $_.Groups[1].Value })
}
foreach ($name in $names) {
    $link=$base+$name
    if (!$DirectRelease) {
        $live=@($links | Where-Object { $_ -ceq $link })
        if ($live.Count -ne 1) { throw "Expected exactly one release link for $name on msgsync.top" }
        $link=$live[0]
    }
    $file=Join-Path $out $name
    Receive-MsgSyncAsset $link $file
    $sha=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
    $local=(Get-FileHash -LiteralPath (Join-Path $expected $name) -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($sha -cne $local) {throw "Published file does not match build for $name"}
    if($name -eq $names[0]) {
        $manifest=@(Get-Content -LiteralPath $file)
        if ($manifest.Count -ne 2) {throw 'Unexpected manifest'}
    } elseif ($manifest -cnotcontains ($sha+'  '+$name)) {throw "SHA-256 manifest mismatch for $name"}
    [pscustomobject]@{File=$name;HTTP=200;Bytes=(Get-Item -LiteralPath $file).Length;SHA256=$sha} | Format-List
}
$apk=Join-Path $out $names[1]
$sdk=Join-Path $env:ANDROID_HOME 'build-tools/36.0.0'
$signature=& (Join-Path $sdk 'apksigner.bat') verify --verbose --print-certs $apk
if ($LASTEXITCODE -ne 0 -or !($signature -match 'SHA-256 digest: b0d5d0ebb5e859c4204747f95240e498775ebe7229d703928bbf2fb47bbc9e52')) {throw 'APK signing identity mismatch'}
$metadata=& (Join-Path $sdk 'aapt.exe') dump badging $apk
if ($LASTEXITCODE -ne 0 -or $metadata[0] -notlike "*name='com.msgsync.client' versionCode='20' versionName='$version'*" -or ($metadata -match 'application-debuggable')) {throw 'Wrong APK metadata'}
$metadata[0]
$exe=Get-Item -LiteralPath (Join-Path $out $names[2])
if ($exe.VersionInfo.ProductVersion -notlike "$version*") {throw 'Wrong EXE metadata'}
$stream=$exe.OpenRead()
$reader=[IO.BinaryReader]::new($stream)
try {
    $stream.Position=60
    $pe=$reader.ReadInt32()
    $stream.Position=$pe
    if ($reader.ReadInt32() -ne 17744 -or $reader.ReadUInt16() -ne 34404) {throw 'Unexpected executable architecture'}
    $stream.Position=$pe+24+68
    if ($reader.ReadUInt16() -ne 2) {throw 'Not a GUI executable'}
} finally {$reader.Dispose()}
'Windows GUI x64 '+$exe.VersionInfo.ProductVersion
'Verified '+$out
