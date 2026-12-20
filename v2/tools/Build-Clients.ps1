#requires -Version 7.2
[CmdletBinding()]
param([switch]$FirstSigningKey,[switch]$WebAlreadyBuilt)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Release-Vault.ps1')
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$folder=Join-Path $repo 'build/msgsync/release'
[void][IO.Directory]::CreateDirectory($folder)
$previousOptions=$env:JAVA_TOOL_OPTIONS
Push-Location (Join-Path $repo 'v2')
try {
    if (!$WebAlreadyBuilt) {
        & npm.cmd run build
        if ($LASTEXITCODE) {throw 'Web build failed'}
    }
    $env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
    & dotnet publish windows/MsgSync.csproj -c Release -p:RestoreLockedMode=true -o ../build/msgsync/win-release
    if ($LASTEXITCODE) {throw 'Windows publish failed'}
    $installer=Join-Path $folder 'MsgSync-Windows-v2.0.1.exe'
    Copy-Item -LiteralPath '../build/msgsync/win-release/MsgSync.exe' -Destination $installer
    if ((Get-Item -LiteralPath $installer).VersionInfo.ProductVersion -notlike '2.0.1*') {throw 'Wrong Windows version'}

    $env:MSGSYNC_KEYSTORE=Join-Path (Get-MsgSyncReleaseDirectory) 'android-msgsync.p12'
    if ($FirstSigningKey -and (Test-Path -LiteralPath $env:MSGSYNC_KEYSTORE)) {throw 'A signing key already exists.'}
    $env:MSGSYNC_SIGN_PASS=Get-MsgSyncReleaseValue android-sign -Initialize:$FirstSigningKey
    $env:JAVA_TOOL_OPTIONS='-Djdk.net.unixdomain.tmpdir=C:\Windows\Temp -Djava.net.preferIPv4Stack=true'
    if ($FirstSigningKey) {
        & keytool.exe -genkeypair -keystore $env:MSGSYNC_KEYSTORE -storetype PKCS12 -alias msgsync -storepass:env MSGSYNC_SIGN_PASS -keypass:env MSGSYNC_SIGN_PASS -keyalg RSA -keysize 3072 -sigalg SHA256withRSA -validity 12000 -dname 'CN=MsgSync Android, O=MsgSync'
        if ($LASTEXITCODE) {throw 'Signing key creation failed'}
    }
    if (!(Test-Path -LiteralPath $env:MSGSYNC_KEYSTORE)) {throw 'Restore the established signing key'}
    & ..\gradlew.bat -p android --no-daemon testReleaseUnitTest lintRelease assembleRelease
    if ($LASTEXITCODE) {throw 'Android release failed'}
    $apk=Join-Path $folder 'MsgSync-Android-v2.0.1.apk'
    Copy-Item -LiteralPath 'android/build/outputs/apk/release/MsgSync-release.apk' -Destination $apk
    $tools=Join-Path $env:ANDROID_HOME 'build-tools/36.0.0'
    & (Join-Path $tools 'apksigner.bat') verify --verbose --print-certs $apk
    if ($LASTEXITCODE) {throw 'APK signature verification failed'}
    $apkInfo=& (Join-Path $tools 'aapt.exe') dump badging $apk
    if ($LASTEXITCODE -or $apkInfo[0] -notlike "*name='com.msgsync.client' versionCode='21' versionName='2.0.1'*" -or ($apkInfo -match 'application-debuggable')) {throw 'APK metadata verification failed'}
    $apkInfo[0]
    $entries=foreach($path in @($apk,$installer)) {
        $hash=(Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
        $hash+'  '+[IO.Path]::GetFileName($path)
    }
    $entries | Set-Content -Encoding utf8NoBOM -LiteralPath (Join-Path $folder 'SHA256SUMS-v2.0.1.txt')
    $entries
} finally {
    $env:MSGSYNC_SIGN_PASS=$null
    $env:MSGSYNC_KEYSTORE=$null
    $env:JAVA_TOOL_OPTIONS=$previousOptions
    Pop-Location
}
