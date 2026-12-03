#Requires -RunAsAdministrator
<#
.SYNOPSIS
  One-Shot Local PostgreSQL 16 + PostgREST Installer & Supabase Migrator for Legacy Server (D:\sumi-server)
.DESCRIPTION
  1. Downloads official portable PostgreSQL 16.6 + PostgREST v16.6 (if not already present)
  2. Initializes D:\sumi-server\pgdata (UTF8), installs native Windows Service SuMi-PostgreSQL (auto-start + crash recovery)
  3. Exports a fresh snapshot from remote Supabase & imports 100% into local PostgreSQL (unless -RepairServicesOnly is set)
  4. Verifies 1:1 row parity across all 59 tables (or REST smoke when -RepairServicesOnly)
  5. Starts local PostgREST (127.0.0.1:5436) + auth proxy (0.0.0.0:5435) inside Session 0 SYSTEM Task (AtStartup + 1m watchdog)
  6. Opens Firewall port 5435 for LAN (192.168.1.0/24) ONLY & updates Legacy .env -> http://127.0.0.1:5435
#>
param(
  [switch]$RepairServicesOnly
)
$ErrorActionPreference = 'Stop'

function Write-Utf8NoBom {
  param([string]$Path, [string]$Content)
  [System.IO.File]::WriteAllText($Path, $Content, (New-Object System.Text.UTF8Encoding $false))
}

$BaseDir = 'D:\sumi-server'
$RepoDir = Join-Path $BaseDir 'sumi-profile-backend'
$PgDir = Join-Path $BaseDir 'pgsql'
$PgData = Join-Path $BaseDir 'pgdata'
$PgrstDir = Join-Path $BaseDir 'postgrest'
$DlDir = Join-Path $BaseDir 'downloads'

if (-not (Test-Path $RepoDir)) {
  throw "Khong tim thay $RepoDir. Hay chay script nay tren may Legacy."
}

New-Item -ItemType Directory -Force -Path $PgDir, $PgrstDir, $DlDir | Out-Null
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
$PgLog = Join-Path $BaseDir 'logs\postgres.log'
New-Item -ItemType Directory -Force -Path (Join-Path $BaseDir 'logs') | Out-Null

if (-not (Test-Path (Join-Path $PgData 'PG_VERSION'))) {
  & $InitDb -D $PgData -U postgres -E UTF8 --locale=C -A trust
  if ($LASTEXITCODE -ne 0) { throw "initdb that bai" }
}

$PgConf = Join-Path $PgData 'postgresql.conf'
$PgConfText = ((Get-Content $PgConf) -replace "^#?listen_addresses\s*=.*", "listen_addresses = '127.0.0.1'" -replace "^#?port\s*=.*", "port = 5432" -replace "^#?max_connections\s*=.*", "max_connections = 100") -join "`r`n"
Write-Utf8NoBom -Path $PgConf -Content "$PgConfText`r`n"

# Stop any foreground console-bound postgres.exe first, then install/start persistent Windows Service (Session 0)
$PgSvcName = 'SuMi-PostgreSQL'
$svc = Get-Service -Name $PgSvcName -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq 'Running') {
  Stop-Service -Name $PgSvcName -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
}
& $PgCtl -D $PgData status *> $null
if ($LASTEXITCODE -eq 0) {
  & $PgCtl -D $PgData stop -m fast -w *> $null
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
if ($RepairServicesOnly) {
  Write-Host "=== [3-4/7] Giu nguyen DB sumi hien co (-RepairServicesOnly) ===" -ForegroundColor Yellow
} else {
  Write-Host "=== [3/7] Xuat du lieu moi nhat tu Supabase Cloud ===" -ForegroundColor Cyan
  node scripts\export_supabase_dump.mjs
  if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Export Supabase that bai" }

  Write-Host "=== [4/7] Tao roles + DB sumi & Nap toan bo 59 bang + RPC + Views ===" -ForegroundColor Cyan
  $RolesSql = @"
DO `$`$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS; END IF;
  GRANT anon, authenticated, service_role TO postgres;
END `$`$;
"@
  & $Psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -c $RolesSql
  if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Tao roles Supabase-compatible that bai" }

  & $Psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -c "DROP DATABASE IF EXISTS sumi;"
  & $Psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE sumi WITH ENCODING 'UTF8';"
  & $Psql -h 127.0.0.1 -p 5432 -U postgres -d sumi -v ON_ERROR_STOP=1 -c "GRANT USAGE, CREATE ON SCHEMA public TO anon, authenticated, service_role;"
  & $Psql -h 127.0.0.1 -p 5432 -U postgres -d sumi -v ON_ERROR_STOP=1 -f (Join-Path $RepoDir 'output\supabase_full_backup.sql')
  if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Import SQL vao local PostgreSQL that bai" }
}

Write-Host "=== [5/7] Cau hinh PostgREST (127.0.0.1:5436) & Auth Proxy (0.0.0.0:5435) ===" -ForegroundColor Cyan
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

$PgrstOutLog = Join-Path $BaseDir 'logs\postgrest.out.log'
$PgrstErrLog = Join-Path $BaseDir 'logs\postgrest.err.log'
$ProxyOutLog = Join-Path $BaseDir 'logs\postgrest_proxy.out.log'
$ProxyErrLog = Join-Path $BaseDir 'logs\postgrest_proxy.err.log'

$StartLocalSupaPs1 = Join-Path $BaseDir 'start_local_supa.ps1'
$StartScriptContent = @"
`$ErrorActionPreference = 'Continue'
`$env:PATH = "$PgBin;$PgrstDir;`$env:PATH"
Set-Location '$RepoDir'
`$pgSvc = Get-Service -Name '$PgSvcName' -ErrorAction SilentlyContinue
if (`$pgSvc -and `$pgSvc.Status -ne 'Running') {
  Start-Service -Name '$PgSvcName' -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}
if (-not (Get-NetTCPConnection -LocalPort 5436 -State Listen -ErrorAction SilentlyContinue)) {
  Get-Process -Name 'postgrest' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Process -FilePath '$PgrstExe' -ArgumentList '$PgrstConf' -WorkingDirectory '$PgrstDir' -WindowStyle Hidden -RedirectStandardOutput '$PgrstOutLog' -RedirectStandardError '$PgrstErrLog'
  Start-Sleep -Seconds 2
}
`$proxyBusy = Get-NetTCPConnection -LocalPort 5435 -State Listen -ErrorAction SilentlyContinue
if (-not `$proxyBusy) {
  Start-Process -FilePath 'node' -ArgumentList 'scripts\postgrest_proxy.mjs' -WorkingDirectory '$RepoDir' -WindowStyle Hidden -RedirectStandardOutput '$ProxyOutLog' -RedirectStandardError '$ProxyErrLog'
}
"@
Write-Utf8NoBom -Path $StartLocalSupaPs1 -Content "$StartScriptContent`r`n"

$Action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$StartLocalSupaPs1`""
$TrigBoot = New-ScheduledTaskTrigger -AtStartup
$TrigWatchdog = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1) -RepetitionDuration (New-TimeSpan -Days 3650)
$TaskSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -StartWhenAvailable
Register-ScheduledTask -TaskName 'SuMi-LocalSupa' -Action $Action -Trigger @($TrigBoot, $TrigWatchdog) -Settings $TaskSettings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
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
  Pop-Location
  throw "PostgREST (5436) hoac Proxy (5435) chua listen!"
}

Write-Host "=== [6/7] Kiem tra Parity & Mo Firewall LAN 192.168.1.0/24 ===" -ForegroundColor Cyan
if ($RepairServicesOnly) {
  node -e "import('dotenv/config').then(async()=>{ const k=process.env.SUPABASE_KEY; const t0=Date.now(); const r=await fetch('http://127.0.0.1:5435/rest/v1/users?select=user_id&limit=1',{headers:{apikey:k,Authorization:'Bearer '+k}}); const d=await r.json(); console.log('[PostgREST Smoke]', r.status, (Date.now()-t0)+'ms', 'rows=', Array.isArray(d)?d.length:0); if(!r.ok) process.exit(1); })"
} else {
  node scripts\verify_local_pg_parity.mjs
}
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Verify parity that bai!" }

Remove-NetFirewallRule -DisplayName 'SuMi-Local-PostgREST-LAN' -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName 'SuMi-Local-PostgREST-LAN' -Direction Inbound -Protocol TCP -LocalPort 5435 -RemoteAddress '192.168.1.0/24' -Action Allow | Out-Null

Write-Host "=== [7/7] Chuyen .env Legacy sang Local PostgREST & Restart Backend ===" -ForegroundColor Cyan
$EnvPath = Join-Path $RepoDir '.env'
$BakPath = Join-Path $RepoDir '.env.cloud.bak'
if (-not (Test-Path $BakPath)) { Copy-Item $EnvPath $BakPath }

$EnvLines = Get-Content $EnvPath
$NewLines = @()
$SetUrl = $false
$SetFb = $false
foreach ($line in $EnvLines) {
  if ($line -match '^SUPABASE_URL=') {
    $NewLines += 'SUPABASE_URL=http://127.0.0.1:5435'
    $SetUrl = $true
  } elseif ($line -match '^SUPABASE_FALLBACK_URL=') {
    $NewLines += 'SUPABASE_FALLBACK_URL=https://supa.thodong.com'
    $SetFb = $true
  } else {
    $NewLines += $line
  }
}
if (-not $SetUrl) { $NewLines += 'SUPABASE_URL=http://127.0.0.1:5435' }
if (-not $SetFb) { $NewLines += 'SUPABASE_FALLBACK_URL=https://supa.thodong.com' }
Write-Utf8NoBom -Path $EnvPath -Content (($NewLines -join "`r`n") + "`r`n")

# Restart port 3000 node backend so Legacy immediately switches to 127.0.0.1:5435
$NodePid = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess
if ($NodePid) { Stop-Process -Id $NodePid -Force }
$HealthOk = $null
for ($i = 0; $i -lt 15; $i++) {
  Start-Sleep -Seconds 1
  try {
    $HealthOk = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/health' -TimeoutSec 2 -ErrorAction Stop
    if ($HealthOk.status) { break }
  } catch {}
}
if ($HealthOk) {
  Write-Host "Legacy Backend OK: status=$($HealthOk.status) version=$($HealthOk.update_version)" -ForegroundColor Green
} else {
  Write-Warning "Legacy Backend chua phan hoi /health sau 15s (neu run_backend.ps1 chua chay, hay khoi dong run_backend.ps1)"
}
Pop-Location

$LanIp = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -like '192.168.*' } | Select-Object -First 1 -ExpandProperty IPAddress)
Write-Host ""
Write-Host "==================================================================" -ForegroundColor Green
Write-Host "  HOAN TAT! LEGACY DA CHAY SUPABASE LOCAL (POSTGRES 16 + POSTGREST)" -ForegroundColor Green
Write-Host "  LAN URL cho TUF & FuyumiAdmin : http://$($LanIp):5435" -ForegroundColor Yellow
Write-Host "  Tunnel (neu bat supa.thodong) : https://supa.thodong.com -> http://127.0.0.1:5435" -ForegroundColor Yellow
Write-Host "==================================================================" -ForegroundColor Green
