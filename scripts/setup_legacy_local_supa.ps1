#Requires -RunAsAdministrator
<#
.SYNOPSIS
  One-Shot Local PostgreSQL 16 + PostgREST Installer & Supabase Migrator for Legacy / TUF Nodes
.DESCRIPTION
  1. Downloads official portable PostgreSQL 16.6 + PostgREST v16.6 (if not already present)
  2. Initializes $BaseDir\pgdata (UTF8), installs native Windows Service SuMi-PostgreSQL (auto-start + crash recovery)
  3. Exports fresh snapshot from Cloud / active Legacy LAN & imports 100% into local PostgreSQL (unless -RepairServicesOnly)
  4. Applies Ver 2.2 delta sync tables, triggers across 59 tables, and RPCs (--target legacy|tuf --apply)
  5. Updates repo .env (NODE_ROLE, DB_URL_*, SUPABASE_URL while preserving secrets) BEFORE starting local PostgREST (127.0.0.1:5436) + auth proxy (0.0.0.0:5435) inside Session 0 SYSTEM Task (AtStartup + 1m watchdog)
  6. Verifies 1:1 row parity across all 59 tables (+ TUF delta catch-up from Legacy LAN), opens Firewall port 5435 for LAN (192.168.1.0/24) ONLY
  7. Restarts Node backend (--update-env for PM2 on TUF) & verifies /health
#>
[CmdletBinding()]
param(
  [ValidateSet('Legacy', 'TUF')]
  [string]$NodeRole = 'Legacy',
  [string]$BaseDir = '',
  [switch]$RepairServicesOnly
)
$ErrorActionPreference = 'Stop'

function Write-Utf8NoBom {
  param([string]$Path, [string]$Content)
  [System.IO.File]::WriteAllText($Path, $Content, [System.Text.UTF8Encoding]::new($false))
}

function Invoke-NativeQuiet {
  param(
    [string]$FilePath,
    [string[]]$Arguments = @()
  )
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    & $FilePath @Arguments *> $null
    return $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEap
  }
}

function Update-EnvFile {
  param(
    [string]$Path,
    [System.Collections.IDictionary]$SetVars,
    [System.Collections.IDictionary]$DefaultVars = @{}
  )
  if (-not (Test-Path $Path)) {
    throw "Khong tim thay file .env tai $Path"
  }
  $lines = Get-Content -Path $Path -Encoding UTF8
  if ($null -eq $lines) { $lines = @() }
  $seen = @{}
  $outLines = New-Object System.Collections.Generic.List[string]

  foreach ($line in $lines) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
      $key = $matches[1]
      $existingVal = $matches[2].Trim()
      $seen[$key] = $true
      if ($SetVars.Contains($key)) {
        $outLines.Add("$key=$($SetVars[$key])")
      } elseif ($DefaultVars.Contains($key) -and [string]::IsNullOrWhiteSpace($existingVal)) {
        $outLines.Add("$key=$($DefaultVars[$key])")
      } else {
        $outLines.Add($line)
      }
    } else {
      $outLines.Add($line)
    }
  }

  foreach ($key in $SetVars.Keys) {
    if (-not $seen.Contains($key)) {
      $outLines.Add("$key=$($SetVars[$key])")
    }
  }
  foreach ($key in $DefaultVars.Keys) {
    if (-not $seen.Contains($key) -and -not $SetVars.Contains($key)) {
      $outLines.Add("$key=$($DefaultVars[$key])")
    }
  }

  Write-Utf8NoBom -Path $Path -Content (($outLines -join "`r`n") + "`r`n")
}

$NodeRoleLower = $NodeRole.ToLowerInvariant()
if ([string]::IsNullOrWhiteSpace($BaseDir)) {
  if ($NodeRole -eq 'TUF') {
    if (-not [string]::IsNullOrWhiteSpace($env:SUMI_DB_DIR)) {
      $BaseDir = $env:SUMI_DB_DIR.Trim()
    } else {
      $BaseDir = 'C:\sumi-local-supa'
    }
  } else {
    $BaseDir = 'D:\sumi-server'
  }
} else {
  $BaseDir = $BaseDir.Trim()
}
if ($BaseDir.Length -gt 3) {
  $BaseDir = $BaseDir.TrimEnd('\', '/')
}

$RepoDir = (Resolve-Path (Split-Path -Parent $PSScriptRoot)).Path
if (-not (Test-Path (Join-Path $RepoDir 'scripts\postgrest_proxy.mjs'))) {
  $FallbackRepo = Join-Path $BaseDir 'sumi-profile-backend'
  if (Test-Path (Join-Path $FallbackRepo 'scripts\postgrest_proxy.mjs')) {
    $RepoDir = $FallbackRepo
  } else {
    throw "Khong tim thay repo sumi-profile-backend (thieu scripts\postgrest_proxy.mjs tai $RepoDir)."
  }
}
if ($RepoDir.Length -gt 3) {
  $RepoDir = $RepoDir.TrimEnd('\', '/')
}

$PgDir = Join-Path $BaseDir 'pgsql'
$PgData = Join-Path $BaseDir 'pgdata'
$PgrstDir = Join-Path $BaseDir 'postgrest'
$DlDir = Join-Path $BaseDir 'downloads'
$LogDir = Join-Path $BaseDir 'logs'

Write-Host "=== SuMi Local DB Setup ($NodeRole): BaseDir=$BaseDir | RepoDir=$RepoDir ===" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $PgDir, $PgrstDir, $DlDir, $LogDir | Out-Null
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Write-Host "=== [1/7] Tai PostgreSQL 16.6 & PostgREST v16.6 ===" -ForegroundColor Cyan
$PgExe = Join-Path $PgDir 'bin\postgres.exe'
if (-not (Test-Path $PgExe)) {
  $PgZip = Join-Path $DlDir 'pgsql-16.6.zip'
  if (-not (Test-Path $PgZip)) {
    Invoke-WebRequest -Uri 'https://get.enterprisedb.com/postgresql/postgresql-16.6-1-windows-x64-binaries.zip' -OutFile $PgZip
  }
  $TmpPg = Join-Path $DlDir 'tmp_pgsql'
  if (Test-Path $TmpPg) { Remove-Item $TmpPg -Recurse -Force }
  Expand-Archive -Path $PgZip -DestinationPath $TmpPg -Force
  Copy-Item -Path (Join-Path $TmpPg 'pgsql\*') -Destination $PgDir -Recurse -Force
  Remove-Item $TmpPg -Recurse -Force
}

$PgrstExe = Join-Path $PgrstDir 'postgrest.exe'
if (-not (Test-Path $PgrstExe)) {
  $PgrstZip = Join-Path $DlDir 'postgrest-v16.6.zip'
  if (-not (Test-Path $PgrstZip)) {
    Invoke-WebRequest -Uri 'https://github.com/PostgREST/postgrest/releases/download/v16.6/postgrest-v16.6-windows-x86-64.zip' -OutFile $PgrstZip
  }
  Expand-Archive -Path $PgrstZip -DestinationPath $PgrstDir -Force
  if (-not (Test-Path $PgrstExe)) {
    $FoundPgrst = Get-ChildItem -Path $PgrstDir -Filter 'postgrest.exe' -Recurse | Select-Object -First 1
    if ($FoundPgrst) { Copy-Item $FoundPgrst.FullName $PgrstExe -Force }
  }
  if (-not (Test-Path $PgrstExe)) { throw "Khong tim thay postgrest.exe sau khi giai nen!" }
}

Write-Host "=== [2/7] Khoi tao PostgreSQL Cluster & Windows Service SuMi-PostgreSQL ===" -ForegroundColor Cyan
$InitDb = Join-Path $PgDir 'bin\initdb.exe'
$PgCtl = Join-Path $PgDir 'bin\pg_ctl.exe'
$Psql = Join-Path $PgDir 'bin\psql.exe'
$PgLog = Join-Path $LogDir 'postgres.log'

if (-not (Test-Path (Join-Path $PgData 'PG_VERSION'))) {
  & $InitDb -D $PgData -U postgres -E UTF8 --locale=C -A trust
  if ($LASTEXITCODE -ne 0) { throw "initdb that bai" }
}

$PgConf = Join-Path $PgData 'postgresql.conf'
$PgConfText = ((Get-Content $PgConf -Encoding UTF8) -replace "^#?listen_addresses\s*=.*", "listen_addresses = '127.0.0.1'" -replace "^#?port\s*=.*", "port = 5432" -replace "^#?max_connections\s*=.*", "max_connections = 100") -join "`r`n"
Write-Utf8NoBom -Path $PgConf -Content "$PgConfText`r`n"

# Stop any foreground console-bound postgres.exe first, then install/start persistent Windows Service (Session 0)
$PgSvcName = 'SuMi-PostgreSQL'
$svc = Get-Service -Name $PgSvcName -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq 'Running') {
  Stop-Service -Name $PgSvcName -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
}
$pgStatusCode = Invoke-NativeQuiet -FilePath $PgCtl -Arguments @('-D', $PgData, 'status')
if ($pgStatusCode -eq 0) {
  [void](Invoke-NativeQuiet -FilePath $PgCtl -Arguments @('-D', $PgData, 'stop', '-m', 'fast', '-w'))
}
if (-not $svc) {
  & $PgCtl register -N $PgSvcName -D $PgData -S auto
  if ($LASTEXITCODE -ne 0) { throw "pg_ctl register service that bai" }
}
sc.exe failure $PgSvcName reset= 86400 actions= restart/5000/restart/5000/restart/5000 | Out-Null
Start-Service -Name $PgSvcName
$PgReady = $false
for ($k = 0; $k -lt 15; $k++) {
  Start-Sleep -Seconds 1
  if (Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue) { $PgReady = $true; break }
}
if (-not $PgReady) { throw "Windows Service $PgSvcName chua listen port 5432, xem log tai $PgLog" }

Push-Location $RepoDir
try {
  $ExportedFreshCloud = $false
  if ($RepairServicesOnly) {
    Write-Host "=== [3-4/7] Giu nguyen DB sumi hien co (-RepairServicesOnly) & cap nhat sync triggers ($NodeRoleLower) ===" -ForegroundColor Yellow
    node scripts\migrate_v2_2_sync_triggers.mjs --target $NodeRoleLower --apply
    if ($LASTEXITCODE -ne 0) { throw "Ap dung sync triggers v2.2 that bai (-RepairServicesOnly)" }
  } else {
    $BackupSqlPath = Join-Path $RepoDir 'output\supabase_full_backup.sql'
    $RowCountsPath = Join-Path $RepoDir 'output\supabase_row_counts.json'
    Write-Host "=== [3/7] Xuat snapshot moi nhat tu Supabase Cloud (se keo them delta Legacy LAN neu co) ===" -ForegroundColor Cyan
    node scripts\export_supabase_dump.mjs
    if ($LASTEXITCODE -eq 0) {
      $ExportedFreshCloud = $true
    } else {
      if ($NodeRole -eq 'TUF' -and (Test-Path $BackupSqlPath) -and (Test-Path $RowCountsPath)) {
        Write-Warning "export_supabase_dump.mjs that bai; TUF dung snapshot san co tai $BackupSqlPath & $RowCountsPath"
      } else {
        throw "Export Supabase that bai (can ca $BackupSqlPath va $RowCountsPath)"
      }
    }

    Write-Host "=== [4/7] Tao roles + DB sumi & Nap toan bo 59 bang + RPC + Views + Ver 2.2 Triggers ===" -ForegroundColor Cyan
    $RolesSql = @"
DO `$`$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN CREATE ROLE authenticator NOINHERIT LOGIN; END IF;
  GRANT anon, authenticated, service_role TO authenticator;
  GRANT anon, authenticated, service_role TO postgres;
END `$`$;
"@
    & $Psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -c $RolesSql
    if ($LASTEXITCODE -ne 0) { throw "Tao roles Supabase-compatible that bai" }

    & $Psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -c "DROP DATABASE IF EXISTS sumi;"
    & $Psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE sumi WITH ENCODING 'UTF8';"
    & $Psql -h 127.0.0.1 -p 5432 -U postgres -d sumi -v ON_ERROR_STOP=1 -c "GRANT USAGE, CREATE ON SCHEMA public TO anon, authenticated, service_role;"
    & $Psql -h 127.0.0.1 -p 5432 -U postgres -d sumi -v ON_ERROR_STOP=1 -f $BackupSqlPath
    if ($LASTEXITCODE -ne 0) { throw "Import SQL vao local PostgreSQL that bai" }

    node scripts\migrate_v2_2_sync_triggers.mjs --target $NodeRoleLower --apply
    if ($LASTEXITCODE -ne 0) { throw "migrate_v2_2_sync_triggers.mjs --target $NodeRoleLower --apply that bai" }
  }

  # Backup & update .env BEFORE starting postgrest_proxy.mjs so TUF never boots as 'legacy'
  $EnvPath = Join-Path $RepoDir '.env'
  $BakPath = Join-Path $RepoDir '.env.cloud.bak'
  if (-not (Test-Path $EnvPath)) {
    throw "Khong tim thay file .env tai $EnvPath"
  }
  $CreatedFreshEnvBackup = $false
  $StartedLocalSupa = $false
  if (-not (Test-Path $BakPath)) {
    Copy-Item -Path $EnvPath -Destination $BakPath
    $CreatedFreshEnvBackup = $true
  }

  try {
    if ($NodeRole -eq 'TUF') {
      $SetEnvVars = [ordered]@{
        'NODE_ROLE'                = 'tuf'
        'SUPABASE_URL'             = 'http://127.0.0.1:5435'
        'SUPABASE_FALLBACK_URL'    = 'https://supa.thodong.com'
        'DB_URL_LEGACY'            = 'http://192.168.1.91:5435'
        'DB_URL_LEGACY_FALLBACK'   = 'https://supa.thodong.com'
        'DB_URL_TUF'               = 'http://127.0.0.1:5435'
        'DB_URL_TUF_FALLBACK'      = ''
        'DB_URL_SUPA'              = 'https://lfvtysacdoadtvskqgkt.supabase.co'
        'DISABLE_PROXY_SYNC_LOOPS' = '1'
      }
      $DefaultEnvVars = [ordered]@{}
    } else {
      $SetEnvVars = [ordered]@{
        'NODE_ROLE'                = 'legacy'
        'SUPABASE_URL'             = 'http://127.0.0.1:5435'
        'SUPABASE_FALLBACK_URL'    = ''
        'DB_URL_LEGACY'            = 'http://127.0.0.1:5435'
        'DB_URL_LEGACY_FALLBACK'   = ''
        'DISABLE_PROXY_SYNC_LOOPS' = '1'
      }
      $DefaultEnvVars = [ordered]@{
        'DB_URL_TUF'          = 'https://tuf-supa.thodong.com'
        'DB_URL_TUF_FALLBACK' = 'https://tuf-supa.thodong.com'
        'DB_URL_SUPA'         = 'https://lfvtysacdoadtvskqgkt.supabase.co'
      }
    }
    Update-EnvFile -Path $EnvPath -SetVars $SetEnvVars -DefaultVars $DefaultEnvVars

    Write-Host "=== [5/7] Cau hinh PostgREST (127.0.0.1:5436) & Auth Proxy (0.0.0.0:5435, role=$NodeRoleLower) ===" -ForegroundColor Cyan
    # Stop running postgrest & proxy BEFORE copying DLLs so libcrypto/libpq are unlocked
    Get-Process -Name 'postgrest' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    $oldProxy = Get-NetTCPConnection -LocalPort 5435 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess
    if ($oldProxy) { Stop-Process -Id $oldProxy -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 1

    $PgBin = Join-Path $PgDir 'bin'
    # PostgREST Windows binary dynamically links libpq.dll (+ OpenSSL/intl DLLs from pgsql\bin)
    foreach ($dll in (Get-ChildItem -Path (Join-Path $PgBin '*.dll'))) {
      $destDll = Join-Path $PgrstDir $dll.Name
      if (-not (Test-Path $destDll) -or ((Get-Item $destDll).Length -ne $dll.Length)) {
        Copy-Item -Path $dll.FullName -Destination $destDll -Force
      }
    }
    $env:PATH = "$PgBin;$PgrstDir;$env:PATH"

    $PgrstConf = Join-Path $PgrstDir 'postgrest.conf'
    $PgrstConfContent = @"
db-uri = "postgres://postgres@127.0.0.1:5432/sumi"
db-schemas = "public"
db-anon-role = "service_role"
server-host = "127.0.0.1"
server-port = 5436
"@
    Write-Utf8NoBom -Path $PgrstConf -Content "$PgrstConfContent`r`n"

    $PgrstOutLog = Join-Path $LogDir 'postgrest.out.log'
    $PgrstErrLog = Join-Path $LogDir 'postgrest.err.log'
    $ProxyOutLog = Join-Path $LogDir 'postgrest_proxy.out.log'
    $ProxyErrLog = Join-Path $LogDir 'postgrest_proxy.err.log'

    $NodeCmd = Get-Command 'node' -ErrorAction SilentlyContinue
    $NodeExe = if ($NodeCmd) { $NodeCmd.Source } else { 'node' }

    $StartLocalSupaPs1 = Join-Path $BaseDir 'start_local_supa.ps1'
    $StartScriptContent = @"
param(
  [string]`$BaseDir = '$BaseDir',
  [string]`$RepoDir = '$RepoDir'
)
`$ErrorActionPreference = 'Continue'
`$PgBin = Join-Path `$BaseDir 'pgsql\bin'
`$PgrstDir = Join-Path `$BaseDir 'postgrest'
`$LogDir = Join-Path `$BaseDir 'logs'
`$PgrstExe = Join-Path `$PgrstDir 'postgrest.exe'
`$PgrstConf = Join-Path `$PgrstDir 'postgrest.conf'
`$PgrstOutLog = Join-Path `$LogDir 'postgrest.out.log'
`$PgrstErrLog = Join-Path `$LogDir 'postgrest.err.log'
`$ProxyOutLog = Join-Path `$LogDir 'postgrest_proxy.out.log'
`$ProxyErrLog = Join-Path `$LogDir 'postgrest_proxy.err.log'
`$env:PATH = "`$PgBin;`$PgrstDir;`$env:PATH"
New-Item -ItemType Directory -Force -Path `$LogDir | Out-Null
Set-Location `$RepoDir
`$pgSvc = Get-Service -Name '$PgSvcName' -ErrorAction SilentlyContinue
if (`$pgSvc -and `$pgSvc.Status -ne 'Running') {
  Start-Service -Name '$PgSvcName' -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}
if (-not (Get-NetTCPConnection -LocalPort 5436 -State Listen -ErrorAction SilentlyContinue)) {
  Get-Process -Name 'postgrest' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Process -FilePath `$PgrstExe -ArgumentList ('"' + `$PgrstConf + '"') -WorkingDirectory `$PgrstDir -WindowStyle Hidden -RedirectStandardOutput `$PgrstOutLog -RedirectStandardError `$PgrstErrLog
  Start-Sleep -Seconds 2
}
`$proxyBusy = Get-NetTCPConnection -LocalPort 5435 -State Listen -ErrorAction SilentlyContinue
if (-not `$proxyBusy) {
  Start-Process -FilePath '$NodeExe' -ArgumentList 'scripts\postgrest_proxy.mjs' -WorkingDirectory `$RepoDir -WindowStyle Hidden -RedirectStandardOutput `$ProxyOutLog -RedirectStandardError `$ProxyErrLog
}
"@
    Write-Utf8NoBom -Path $StartLocalSupaPs1 -Content "$StartScriptContent`r`n"

    $Action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$StartLocalSupaPs1`" -BaseDir `"$BaseDir`" -RepoDir `"$RepoDir`""
    $TrigBoot = New-ScheduledTaskTrigger -AtStartup
    $TrigWatchdog = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1) -RepetitionDuration (New-TimeSpan -Days 3650)
    $TaskSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -StartWhenAvailable
    Register-ScheduledTask -TaskName 'SuMi-LocalSupa' -Action $Action -Trigger @($TrigBoot, $TrigWatchdog) -Settings $TaskSettings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
    $StartedLocalSupa = $true
    Start-ScheduledTask -TaskName 'SuMi-LocalSupa'

    $PgrstReady = $false
    for ($w = 0; $w -lt 20; $w++) {
      Start-Sleep -Seconds 1
      $p5436 = Get-NetTCPConnection -LocalPort 5436 -State Listen -ErrorAction SilentlyContinue
      $p5435 = Get-NetTCPConnection -LocalPort 5435 -State Listen -ErrorAction SilentlyContinue
      if ($p5436 -and $p5435) { $PgrstReady = $true; break }
    }
    if (-not $PgrstReady) {
      if (Test-Path $PgrstErrLog) { Write-Host "--- postgrest.err.log ---"; Get-Content $PgrstErrLog -Tail 25 }
      if (Test-Path $PgrstOutLog) { Write-Host "--- postgrest.out.log ---"; Get-Content $PgrstOutLog -Tail 25 }
      if (Test-Path $ProxyErrLog) { Write-Host "--- postgrest_proxy.err.log ---"; Get-Content $ProxyErrLog -Tail 25 }
      throw "PostgREST (5436) hoac Proxy (5435) chua listen!"
    }

    Write-Host "=== [6/7] Kiem tra Parity & Mo Firewall LAN 192.168.1.0/24 ===" -ForegroundColor Cyan
    if ($RepairServicesOnly) {
      node -e "import('dotenv/config').then(async()=>{ const k=process.env.SUPABASE_KEY; const t0=Date.now(); const r=await fetch('http://127.0.0.1:5435/rest/v1/users?select=user_id&limit=1',{headers:{apikey:k,Authorization:'Bearer '+k}}); const d=await r.json(); console.log('[PostgREST Smoke]', r.status, (Date.now()-t0)+'ms', 'rows=', Array.isArray(d)?d.length:0); if(!r.ok) process.exit(1); })"
    } else {
      node scripts\verify_local_pg_parity.mjs
    }
    if ($LASTEXITCODE -ne 0) { throw "Verify parity that bai!" }

    if ($NodeRole -eq 'TUF' -and -not $RepairServicesOnly) {
      Write-Host "=== [6b/7] Dong bo delta moi nhat tu Legacy LAN (http://192.168.1.91:5435) -> TUF ===" -ForegroundColor Cyan
      $env:SUMI_EXPORTED_FRESH_CLOUD = if ($ExportedFreshCloud) { '1' } else { '0' }
      try {
        @'
import 'dotenv/config';
import { deduplicateSyncChanges } from './src/services/dbSyncService.js';

const key = String(process.env.SUPABASE_KEY || '').trim();
if (!key) {
  console.warn('[TUF Seed Catchup] Thieu SUPABASE_KEY, bo qua buoc keo delta Legacy.');
  process.exit(0);
}

const candidates = [...new Set([
  String(process.env.DB_URL_LEGACY || '').trim().replace(/\/+$/, ''),
  String(process.env.DB_URL_LEGACY_FALLBACK || '').trim().replace(/\/+$/, ''),
  'http://192.168.1.91:5435',
  'https://supa.thodong.com',
].filter(Boolean))];
let activeLegacy = null;
for (const base of candidates) {
  try {
    const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      activeLegacy = base;
      break;
    }
  } catch {
    // try next
  }
}

if (!activeLegacy) {
  console.log('[TUF Seed Catchup] Legacy LAN/Tunnel khong phan hoi - su dung nguyen ban snapshot Cloud.');
  process.exit(0);
}

const exportedFreshCloud = process.env.SUMI_EXPORTED_FRESH_CLOUD === '1';
let afterSeq = 0;
if (exportedFreshCloud) {
  const probeRes = await fetch(`${activeLegacy}/rest/v1/rpc/rpc_sumi_sync_pull`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: key,
      Authorization: `Bearer ${key}`,
      'x-sumi-sync-internal': '1',
    },
    body: JSON.stringify({ p_after_seq: 0, p_limit: 1 }),
    signal: AbortSignal.timeout(8000),
  });
  if (probeRes.status === 404) {
    console.log(`[TUF Seed Catchup] ${activeLegacy} chua cai rpc_sumi_sync_pull - giu nguyen Cloud snapshot.`);
    process.exit(0);
  }
  if (!probeRes.ok) {
    console.warn(`[TUF Seed Catchup] Legacy probe HTTP ${probeRes.status} - bo qua delta pull.`);
    process.exit(0);
  }
  const rawProbe = await probeRes.json();
  const probe = Array.isArray(rawProbe) ? rawProbe[0] : rawProbe;
  const stateLastPushSupa = Number(probe?.state?.last_push_seq?.supa ?? 0);
  if (Number.isFinite(stateLastPushSupa) && stateLastPushSupa > 0) {
    afterSeq = Math.max(0, Math.floor(stateLastPushSupa));
    console.log(`[TUF Seed Catchup] Fresh Cloud export: bat dau keo delta Legacy tu seq=${afterSeq} (last_push_seq.supa).`);
  }
}

let totalApplied = 0;
for (let batch = 0; batch < 200; batch++) {
  const pullRes = await fetch(`${activeLegacy}/rest/v1/rpc/rpc_sumi_sync_pull`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: key,
      Authorization: `Bearer ${key}`,
      'x-sumi-sync-internal': '1',
    },
    body: JSON.stringify({ p_after_seq: afterSeq, p_limit: 500 }),
    signal: AbortSignal.timeout(8000),
  });
  if (pullRes.status === 404) {
    console.log(`[TUF Seed Catchup] ${activeLegacy} chua cai rpc_sumi_sync_pull - giu nguyen Cloud snapshot.`);
    process.exit(0);
  }
  if (!pullRes.ok) {
    console.warn(`[TUF Seed Catchup] Legacy pull HTTP ${pullRes.status} - bo qua delta pull.`);
    process.exit(0);
  }
  const rawPulled = await pullRes.json();
  const pulled = Array.isArray(rawPulled) ? rawPulled[0] : rawPulled;
  const rows = Array.isArray(pulled?.rows) ? pulled.rows : [];
  const sequences = pulled?.sequences && typeof pulled.sequences === 'object' ? pulled.sequences : {};
  const compacted = deduplicateSyncChanges(rows);

  if (compacted.length > 0 || Object.keys(sequences).length > 0) {
    const applyRes = await fetch('http://127.0.0.1:5435/rest/v1/rpc/rpc_sumi_sync_apply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: `Bearer ${key}`,
        'x-sumi-sync-internal': '1',
      },
      body: JSON.stringify({ p_changes: compacted, p_sequences: sequences, p_revert_deletes: [] }),
      signal: AbortSignal.timeout(15000),
    });
    if (!applyRes.ok) {
      const errTxt = await applyRes.text().catch(() => '');
      throw new Error(`rpc_sumi_sync_apply local failed HTTP ${applyRes.status}: ${errTxt}`);
    }
    totalApplied += compacted.length;
  }

  afterSeq = Number(pulled?.maxSeq ?? afterSeq);
  if (!pulled?.hasMore || rows.length === 0) break;
}

console.log(`[TUF Seed Catchup] Da keo va ap dung ${totalApplied} thay doi tu ${activeLegacy} (seq=${afterSeq}).`);
'@ | node --input-type=module -
        if ($LASTEXITCODE -ne 0) { throw "Dong bo delta tu Legacy sang TUF that bai!" }
      } finally {
        Remove-Item Env:SUMI_EXPORTED_FRESH_CLOUD -ErrorAction SilentlyContinue
      }
    }

    Remove-NetFirewallRule -DisplayName 'SuMi-Local-PostgREST-LAN' -ErrorAction SilentlyContinue
    New-NetFirewallRule -DisplayName 'SuMi-Local-PostgREST-LAN' -Direction Inbound -Protocol TCP -LocalPort 5435 -RemoteAddress '192.168.1.0/24' -Action Allow | Out-Null
  } catch {
    if ($StartedLocalSupa) {
      try {
        Stop-ScheduledTask -TaskName 'SuMi-LocalSupa' -ErrorAction SilentlyContinue
      } catch {}
      $failedProxyPid = Get-NetTCPConnection -LocalPort 5435 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess
      if ($failedProxyPid) {
        Stop-Process -Id $failedProxyPid -Force -ErrorAction SilentlyContinue
      }
    }
    if ($CreatedFreshEnvBackup -and (Test-Path $BakPath)) {
      Copy-Item -Path $BakPath -Destination $EnvPath -Force
      Remove-Item -Path $BakPath -Force -ErrorAction SilentlyContinue
      Write-Warning "Da khoi phuc .env tu backup tam do buoc cap nhat .env / [5-6/7] that bai."
    }
    throw
  }

  Write-Host "=== [7/7] Khoi dong lai $NodeRole Backend de nhan .env moi ===" -ForegroundColor Cyan
  if ($NodeRole -eq 'TUF') {
    $Pm2Cmd = Get-Command 'pm2' -ErrorAction SilentlyContinue
    $RestartedViaPm2 = $false
    if ($Pm2Cmd) {
      $pm2DescribeCode = Invoke-NativeQuiet -FilePath $Pm2Cmd.Source -Arguments @('describe', 'sumi-tuf')
      if ($pm2DescribeCode -eq 0) {
        $pm2RestartCode = Invoke-NativeQuiet -FilePath $Pm2Cmd.Source -Arguments @('restart', 'sumi-tuf', '--update-env')
        if ($pm2RestartCode -eq 0) {
          $RestartedViaPm2 = $true
        }
      }
    }
    if (-not $RestartedViaPm2) {
      $NodePid = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess
      if ($NodePid) { Stop-Process -Id $NodePid -Force }
    }
  } else {
    $NodePid = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess
    if ($NodePid) { Stop-Process -Id $NodePid -Force }
  }

  $HealthOk = $null
  for ($i = 0; $i -lt 15; $i++) {
    Start-Sleep -Seconds 1
    try {
      $HealthOk = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/health' -TimeoutSec 2 -ErrorAction Stop
      if ($HealthOk.status) { break }
    } catch {}
  }
  if ($HealthOk) {
    Write-Host "$NodeRole Backend OK: status=$($HealthOk.status) version=$($HealthOk.update_version)" -ForegroundColor Green
  } else {
    Write-Warning "$NodeRole Backend chua phan hoi /health sau 15s (neu chua chay pm2/run_backend.ps1, hay khoi dong thu cong)"
  }
} finally {
  Pop-Location
}

$LanIp = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -like '192.168.*' } | Select-Object -First 1 -ExpandProperty IPAddress)
Write-Host ""
Write-Host "==================================================================" -ForegroundColor Green
Write-Host "  HOAN TAT! $NodeRole DA CHAY SUPABASE LOCAL (POSTGRES 16 + POSTGREST)" -ForegroundColor Green
Write-Host "  BaseDir                       : $BaseDir" -ForegroundColor Yellow
Write-Host "  LAN URL (:5435)               : http://$($LanIp):5435" -ForegroundColor Yellow
if ($NodeRole -eq 'TUF') {
  Write-Host "  Tunnel (them vao sumi-tuf)    : tuf-supa.thodong.com -> http://127.0.0.1:5435" -ForegroundColor Yellow
} else {
  Write-Host "  Tunnel (neu bat supa.thodong) : https://supa.thodong.com -> http://127.0.0.1:5435" -ForegroundColor Yellow
}
Write-Host "==================================================================" -ForegroundColor Green
