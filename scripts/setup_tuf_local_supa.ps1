#Requires -RunAsAdministrator
<#
.SYNOPSIS
  One-Shot Local PostgreSQL 16 + PostgREST Installer & Supabase Migrator for TUF Node
.DESCRIPTION
  Thin wrapper invoking scripts/setup_legacy_local_supa.ps1 with -NodeRole TUF.
  Default BaseDir on TUF is $env:SUMI_DB_DIR (if set) or C:\sumi-local-supa unless -BaseDir is provided.
#>
[CmdletBinding()]
param(
  [string]$BaseDir = '',
  [switch]$RepairServicesOnly
)
$ErrorActionPreference = 'Stop'

$ForwardArgs = @{}
foreach ($kv in $PSBoundParameters.GetEnumerator()) {
  $ForwardArgs[$kv.Key] = $kv.Value
}
$ForwardArgs['NodeRole'] = 'TUF'

$TargetScript = Join-Path $PSScriptRoot 'setup_legacy_local_supa.ps1'
if (-not (Test-Path $TargetScript)) {
  throw "Khong tim thay script goc: $TargetScript"
}

& $TargetScript @ForwardArgs
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}
