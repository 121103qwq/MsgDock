#requires -Version 7.2
# Only for rolling back the FIRST binding of the previously empty zone.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9-]{6,48}$')][string]$Run,
    [Parameter(Mandatory)][ValidateSet('Arm','Continue','Restore','Check')][string]$Action,
    [ValidateRange(60,1200)][int]$Seconds=300
)
$ErrorActionPreference='Stop'
$env:WRANGLER_SEND_METRICS='false'
$root=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
Set-Location (Join-Path $root 'v2')
$prefix=Join-Path $root ('build/msgsync/domain-'+$Run)
$baseline=Get-Content -LiteralPath ($prefix+'.json') -Raw | ConvertFrom-Json
if ($baseline.zone -ne 'msgsync.top' -or $baseline.active -ne 'active' -or $baseline.domains.Count -or $baseline.records.Count -or $baseline.routes.Count) {throw 'Not a new empty zone'}
$base='https://api.cloudflare.com/client/v4'
$cli=(Resolve-Path 'node_modules/.bin/wrangler.cmd').Path
function Request-MsgSyncControl([string]$Path,[string]$Method='GET') {
    $r=Invoke-RestMethod -Uri ($base+$Path) -Method $Method -Headers $script:headers -TimeoutSec 20 -SkipHttpErrorCheck
    if (!$r.success){ throw 'Cloudflare API declined operation' }
    return $r.result
}
function Connect-MsgSyncControl {
    $auth=& $cli auth token --json 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'Wrangler authorization required' }
    $script:headers=@{ Authorization='Bearer '+(($auth -join '') | ConvertFrom-Json).token }
    $zone=Request-MsgSyncControl '/zones?name=msgsync.top'
    if ($zone.name -ne 'msgsync.top' -or !$zone.account.id) { throw 'Zone verification failed' }
    $script:domains='/accounts/'+$zone.account.id+'/workers/domains'
}
function Get-MsgSyncDomain {
    $entries=@(Request-MsgSyncControl ($script:domains+'?hostname=msgsync.top') | Where-Object {$_.hostname -eq 'msgsync.top'})
    if ($entries.Count -gt 1 -or ($entries.Count -eq 1 -and ($entries[0].service -ne 'msgsync-v2' -or $entries[0].environment -ne 'production'))) { throw 'The domain belongs to another service' }
    if ($entries.Count -eq 1) {return $entries[0]}
}
function Write-MsgSyncState([string]$Note) {
    Add-Content -LiteralPath ($prefix+'.state') -Value ((Get-Date -Format o)+' '+$Note)
}
if ($Action -in @('Arm','Check','Continue')) {
    Connect-MsgSyncControl
    $domain=Get-MsgSyncDomain
    if ($Action -eq 'Check') {
        if ($domain) {'owned'} else {'unbound'}
        return
    }
    if ($Action -eq 'Continue') {
        if (!$domain -or !(Test-Path -LiteralPath ($prefix+'.state')) -or (Test-Path -LiteralPath ($prefix+'.cancel'))) {throw 'No initial guard'}
    } elseif ($domain -or (Test-Path -LiteralPath ($prefix+'.state')) -or (Test-Path -LiteralPath ($prefix+'.cancel'))) {throw 'Guard is not new'}
    $deadline=[DateTime]::UtcNow.AddSeconds($Seconds)
    Write-MsgSyncState 'armed'
    do {
        Start-Sleep -Seconds 2
        if (Test-Path -LiteralPath ($prefix+'.cancel')) {Write-MsgSyncState 'cancelled';return}
    } while ([DateTime]::UtcNow -lt $deadline)
}
for ($attempt=0;$attempt -lt 6;$attempt++) {
    try {
        Connect-MsgSyncControl
        $domain=Get-MsgSyncDomain
        if ($domain) {
            if ($domain.id -notmatch '^([a-f0-9]{32}|[a-f0-9]{40})$') {throw 'Unexpected domain ID'}
            if ($Action -ne 'Restore' -and (Test-Path -LiteralPath ($prefix+'.cancel'))) {Write-MsgSyncState 'cancelled';return}
            $null=Request-MsgSyncControl ($script:domains+'/'+$domain.id) 'DELETE'
            if (Get-MsgSyncDomain) {throw 'Still associated'}
        }
        Write-MsgSyncState 'restored'
        return
    } catch {
        Write-MsgSyncState 'retry'
        Start-Sleep -Seconds 12
    }
}
Write-MsgSyncState 'manual check required'
throw 'Could not confirm rollback'
