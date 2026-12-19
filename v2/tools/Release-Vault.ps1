#requires -Version 7.2
# Do not print the result. Signing and Worker secrets must stay outside the checkout.
function Get-MsgSyncReleaseDirectory {
    if (!$IsWindows) { throw 'Run the release task as the signing Windows user.' }
    $root = Join-Path $env:LOCALAPPDATA 'MsgSync-Release'
    [void][IO.Directory]::CreateDirectory($root)
    return $root
}
function Get-MsgSyncReleaseValue {
    param([Parameter(Mandatory)][ValidateSet('android-sign','worker-pepper')][string]$Name,[switch]$Initialize)
    $file = Join-Path (Get-MsgSyncReleaseDirectory) ($Name+'.dpapi')
    $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
    $context = [Text.Encoding]::UTF8.GetBytes('MsgSync/v2/'+$Name)
    if (!(Test-Path -LiteralPath $file)) {
        if (!$Initialize) { throw "Missing protected value for $Name. Restore the original, do not rotate by accident." }
        $bytes = [Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
        try {
            $cipher = [Security.Cryptography.ProtectedData]::Protect($bytes,$context,$scope)
            $out = [IO.File]::Open($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
            try { $out.Write($cipher) } finally { $out.Dispose() }
        } finally { [Array]::Clear($bytes) }
    }
    $plain = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file),$context,$scope)
    try { return [Convert]::ToHexString($plain) } finally { [Array]::Clear($plain) }
}
