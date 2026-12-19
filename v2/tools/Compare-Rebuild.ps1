#requires -Version 7.2
# Read-only comparison. Downloaded files and rebuilt files are never executed.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PublishedDirectory,
    [Parameter(Mandatory)][string]$RebuiltApk,
    [Parameter(Mandatory)][string]$RebuiltExe
)
$ErrorActionPreference = 'Stop'

function Get-MsgSyncEntryHashes([string]$Path) {
    $archive = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Path).Path)
    $lookup = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
    try {
        foreach ($entry in $archive.Entries) {
            $stream = $entry.Open()
            try {
                $digest = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash
                $lookup.Add($entry.FullName, $digest)
            } finally {
                $stream.Dispose()
            }
        }
        return ,$lookup
    } finally {
        $archive.Dispose()
    }
}

$apk = Join-Path $PublishedDirectory 'MsgSync-Android-v2.0.0.apk'
$exe = Join-Path $PublishedDirectory 'MsgSync-Windows-v2.0.0.exe'
$apkHash = (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash
$exeHash = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
if ($apkHash -ne '65239013ac8f6086069f52ef8e04d9c09c762fb5dd019b87fffa8879019f7dc0' -or
    $exeHash -ne '36bc9f3aa3e3a10b7ab2d7b847e207c7210a65fe17bc4ce10d20c0dc627446eb') {
    throw 'Expected the two published MsgSync v2.0.0 files. Check their origin before proceeding.'
}

$published = Get-MsgSyncEntryHashes $apk
$rebuilt = Get-MsgSyncEntryHashes $RebuiltApk
if ($published.Count -ne $rebuilt.Count) { throw 'APK entry count mismatch.' }
foreach ($item in $published.GetEnumerator()) {
    if (!$rebuilt.ContainsKey($item.Key) -or $rebuilt[$item.Key] -cne $item.Value) {
        throw ('APK entry mismatch: ' + $item.Key)
    }
}
if ((Get-FileHash -LiteralPath $RebuiltExe -Algorithm SHA256).Hash -cne $exeHash) {
    throw 'Windows executable mismatch. Check source revision, SDK version and line endings.'
}
[pscustomobject]@{
    Version = '2.0.0'
    MatchingApkEntries = $published.Count
    PublishedApkSha256 = $apkHash.ToLowerInvariant()
    WindowsBytes = (Get-Item -LiteralPath $exe).Length
    MatchingWindowsSha256 = $exeHash.ToLowerInvariant()
    Scope = 'All uncompressed APK entries and complete EXE. Verify APK signing identity separately.'
}
