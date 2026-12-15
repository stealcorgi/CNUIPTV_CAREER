<#
  [대회] CNU IPTV 도우미 — 미니PC 키오스크 설치 (미니PC에서 한 번만 실행)
  (운영 중인 CNU IPTV 도우미와 이름·폴더가 달라 서로 영향 없음)

  하는 일
    1) Chrome(없으면 Edge)을 키오스크 모드로 띄우는 실행기를 %LOCALAPPDATA%\TVHelperKiosk 에 만든다.
       - 켜질 때 인터넷이 붙을 때까지 최대 3분 기다렸다가 화면을 띄운다.
       - 브라우저가 꺼지면(오류, 실수로 Alt+F4) 5초 뒤 다시 띄운다.
    2) Windows 시작프로그램에 등록 → 미니PC가 켜지면 자동으로 재생.
    3) 바탕화면에 [CNU IPTV 도우미 시작] / [CNU IPTV 도우미 중지] 바로가기를 만든다.
    4) 전원 옵션: 화면 꺼짐·절전 모드 끔 (전원 연결 시). 원래 값은 백업해 두고 해제 때 되돌린다.
    5) 업체 플레이어(UXBuilder, D:\Uxplayer)가 있으면 '지우지 않고 잠시 멈춘다'.
       - 시작프로그램의 JobAlive 바로가기를 백업 폴더로 옮기고, JobAlive·UxPlayer·CliAgency 를 끈다.
       - 업체 플레이어가 하던 '매일 18:00 PC 끄기'(ClientInformation.ini SHUTTIME)를 Windows 작업으로 대신한다.
       - 해제(-Remove)하면 바로가기를 제자리로 돌려놓고 JobAlive 를 다시 켠다 → 원래 송출로 복구.

  사용
    설치 :  powershell -ExecutionPolicy Bypass -File setup_kiosk.ps1 -Tv TV1
    해제 :  powershell -ExecutionPolicy Bypass -File setup_kiosk.ps1 -Remove
#>
param(
  [string]$Tv = "",
  [switch]$Remove,
  [switch]$NoStart,
  [switch]$Preview   # 실행기 파일만 만들고 끝냄 (점검용: 바로가기·전원·시작 안 함)
)

$ErrorActionPreference = "Stop"
if (-not $Remove -and -not $Tv) { $Tv = Read-Host "이 TV의 코드를 입력하세요 (관리 콘솔 'TV 편성' 화면에 표시, 예: TV1)" }
$Tv       = $Tv.Trim().ToUpper()
$Url      = "https://stealcorgi.github.io/CNUIPTV_CAREER/?tv=$Tv"
$Dir      = Join-Path $env:LOCALAPPDATA "TVHelperKiosk"
$Startup  = [Environment]::GetFolderPath("Startup")
$Desktop  = [Environment]::GetFolderPath("Desktop")
if (-not $Startup) { $Startup = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Startup" }
if (-not $Desktop) { $Desktop = Join-Path $env:USERPROFILE "Desktop" }
# 시작프로그램 폴더가 아예 없는 PC가 있다(2026-12-14 실제로 겪음): 없으면 만든다
New-Item -ItemType Directory -Force -Path $Startup, $Desktop -ErrorAction SilentlyContinue | Out-Null
$AutoLnk  = Join-Path $Startup "CNU IPTV 도우미.lnk"
$StartLnk = Join-Path $Desktop "CNU IPTV 도우미 시작.lnk"
$StopLnk  = Join-Path $Desktop "CNU IPTV 도우미 중지.lnk"
$Ps       = Join-Path $env:WINDIR "System32\WindowsPowerShell\v1.0\powershell.exe"
$UxDir    = "D:\Uxplayer"
$Backup   = Join-Path $Dir "ux_backup"
$ShutTask = "CNU IPTV 도우미 자동종료"

# ---- 업체 플레이어(UXBuilder) 잠시 멈춤 / 복구 ----
function Get-AcMinutes([string]$sub, [string]$setting) {
  $line = powercfg /query SCHEME_CURRENT $sub $setting | Where-Object { $_ -match 'AC' -and $_ -match '0x[0-9a-fA-F]+' } | Select-Object -First 1
  if ($line -match '(0x[0-9a-fA-F]+)\s*$') { return [int]([Convert]::ToInt32($Matches[1], 16) / 60) }
  return $null
}
function Save-Power {
  New-Item -ItemType Directory -Force -Path $Backup | Out-Null
  $f = Join-Path $Backup "power.txt"
  if (Test-Path $f) { return }                    # 두 번 설치해도 처음 값을 지킨다
  $m = Get-AcMinutes SUB_VIDEO VIDEOIDLE; $st = Get-AcMinutes SUB_SLEEP STANDBYIDLE
  if ($m -ne $null -and $st -ne $null) { Set-Content -Path $f -Value "$m`n$st" }
}
function Restore-Power {
  $f = Join-Path $Backup "power.txt"
  if (-not (Test-Path $f)) { return "백업 없음 (그대로 둠)" }
  $v = Get-Content $f
  powercfg /change monitor-timeout-ac $v[0] | Out-Null
  powercfg /change standby-timeout-ac $v[1] | Out-Null
  Remove-Item -Force $f
  return "화면 꺼짐 $($v[0])분 · 절전 $($v[1])분 (0 = 안 함) 으로 복구"
}
function Pause-Ux {
  New-Item -ItemType Directory -Force -Path $Backup | Out-Null
  $moved = @()
  Get-ChildItem -Path $Startup -Filter "*JobAlive*" -ErrorAction SilentlyContinue | ForEach-Object {
    Move-Item -Force -Path $_.FullName -Destination (Join-Path $Backup $_.Name); $moved += $_.Name
  }
  foreach ($n in "JobAlive", "UxPlayer", "UXPlaye_old", "CliAgency") {   # 감시 프로그램(JobAlive)부터 끈다
    Get-Process -Name $n -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  }
  # 업체 플레이어가 하던 매일 PC 끄기를 대신한다
  $ini = Join-Path $UxDir "ClientInformation.ini"; $hhmm = "1800"
  if (Test-Path $ini) {
    $t = Get-Content $ini -Raw
    if ($t -match '(?ms)\[SHUTTIME\][^\[]*?USE=(\d)' -and $Matches[1] -eq '0') { $hhmm = "" }
    elseif ($t -match '(?ms)\[SHUTTIME\][^\[]*?COMMON=(\d{4})') { $hhmm = $Matches[1] }
  }
  $shut = "없음 (업체 설정에서 꺼 둠)"
  if ($hhmm) {
    $at = $hhmm.Substring(0, 2) + ":" + $hhmm.Substring(2, 2)
    schtasks /create /f /tn $ShutTask /sc daily /st $at /tr "shutdown /s /f /t 60" | Out-Null
    $shut = if ($LASTEXITCODE -eq 0) { "매일 $at PC 끄기 (업체 플레이어 설정과 같음)" } else { "등록 실패 - 자동 종료가 안 됨 (관리자 권한으로 다시 실행)" }
  }
  return @{ moved = ($moved -join ", "); shut = $shut }
}
function Resume-Ux {
  cmd /c "schtasks /delete /f /tn `"$ShutTask`" >nul 2>&1"      # 작업이 없어도 멈추지 않게 (예전에는 여기서 멈춰 복구가 안 됐음)
  $back = @()
  if (Test-Path $Backup) {
    Get-ChildItem -Path $Backup -Filter "*.lnk" | ForEach-Object {
      Move-Item -Force -Path $_.FullName -Destination (Join-Path $Startup $_.Name); $back += $_.Name
    }
  }
  $job = Join-Path $UxDir "JobAlive.exe"
  if ($back.Count -and (Test-Path $job)) { Start-Process -FilePath $job -WorkingDirectory $UxDir }
  return ($back -join ", ")
}

function New-Shortcut([string]$Path, [string]$ScriptFile) {
  $sh = New-Object -ComObject WScript.Shell
  $l = $sh.CreateShortcut($Path)
  $l.TargetPath = $Ps
  $l.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$ScriptFile`""
  $l.WorkingDirectory = $Dir
  $l.WindowStyle = 7
  $l.Save()
}

function Stop-Kiosk {
  New-Item -ItemType File -Force -Path (Join-Path $Dir "stop.flag") | Out-Null
  Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" |
    Where-Object { $_.CommandLine -like "*TVHelperKiosk*" } |
    ForEach-Object { try { Invoke-CimMethod -InputObject $_ -MethodName Terminate | Out-Null } catch {} }
}

if ($Remove) {
  if (Test-Path $Dir) { Stop-Kiosk }
  Remove-Item -Force -ErrorAction SilentlyContinue $AutoLnk, $StartLnk, $StopLnk
  $back = Resume-Ux
  $pw = Restore-Power
  Write-Host "키오스크 자동 시작을 해제했습니다. (브라우저 데이터 폴더 $Dir 는 남겨 둠)"
  Write-Host "  전원      : $pw"
  if ($back) { Write-Host "  업체 플레이어: 시작프로그램에 '$back' 를 되돌리고 JobAlive 를 다시 켰습니다 → 원래 송출로 복구" -ForegroundColor Green }
  else { Write-Host "  업체 플레이어: 되돌릴 백업이 없습니다 (처음부터 없었거나 이미 복구됨)" }
  exit 0
}

# ---- 브라우저 찾기: Chrome 우선, 없으면 Windows 기본 Edge ----
$candidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$Browser = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $Browser) {
  Write-Host "Chrome 또는 Edge를 찾지 못했습니다. Chrome을 설치한 뒤 다시 실행하세요." -ForegroundColor Red
  exit 1
}
$IsEdge = $Browser -like "*msedge.exe"

# ---- TV 코드가 관리 콘솔에 등록돼 있는지 먼저 확인 (안 돼 있으면 화면에 홍보물이 안 나온다) ----
try {
  $api = "https://script.google.com/macros/s/AKfycbyZdUjvdrX_js2EgvThemoi4jEVYVq8ZbFcoxUxRbHZwyQxYuKSJQTi3vzGMJWK4mYiRw/exec?action=playlist&tv=$Tv"
  $chk = Invoke-RestMethod -Uri $api -TimeoutSec 30
} catch { $chk = $null; Write-Host "TV 코드를 확인하지 못했습니다(인터넷 확인). 설치는 계속합니다." -ForegroundColor Yellow }
if ($chk -and $chk.error) {
  Write-Host ""
  Write-Host "TV 코드 '$Tv' 가 관리 콘솔에 등록돼 있지 않습니다." -ForegroundColor Red
  Write-Host "  관리 콘솔 (4) TV관리 → '+ 우리 TV 추가' 에서 $Tv 를 먼저 추가한 뒤 다시 실행하세요."
  exit 1
}
if ($chk -and $chk.tv) { Write-Host "TV 코드 확인: $Tv ($($chk.tv.name))" -ForegroundColor Green }

New-Item -ItemType Directory -Force -Path $Dir | Out-Null
$BrowserData = Join-Path $Dir "browser"

$flags = @(
  "--kiosk", "--noerrdialogs", "--disable-session-crashed-bubble", "--disable-infobars",
  "--no-first-run", "--no-default-browser-check", "--disable-features=Translate",
  "--autoplay-policy=no-user-gesture-required", "--overscroll-history-navigation=0",
  "--disable-pinch", "--check-for-update-interval=31536000",
  "--user-data-dir=`"$BrowserData`""
)
if ($IsEdge) { $flags += "--edge-kiosk-type=fullscreen" }
$argLine = ($flags -join " ") + " `"$Url`""

# ---- 실행기 (UTF-8 BOM으로 저장: 한글 사용자 폴더에서도 동작) ----
$launcher = @"
# IPTV kiosk launcher - generated by setup_kiosk.ps1
`$dir = '$Dir'
`$flag = Join-Path `$dir 'stop.flag'
Remove-Item -Force -ErrorAction SilentlyContinue `$flag
Start-Transcript -Path (Join-Path `$dir 'kiosk.log') -Append | Out-Null

# wait for the network (up to 3 minutes) so the TV does not show an offline page
for (`$i = 0; `$i -lt 36; `$i++) {
  try { Invoke-WebRequest -UseBasicParsing -Method Head -TimeoutSec 5 -Uri '$Url' | Out-Null; break } catch { Start-Sleep -Seconds 5 }
}

while (`$true) {
  "`$(Get-Date -Format s) start browser"
  `$p = Start-Process -FilePath '$Browser' -ArgumentList '$($argLine -replace "'", "''")' -PassThru
  `$p.WaitForExit()
  # the first process may hand off to a child; wait until no kiosk browser is left
  do {
    Start-Sleep -Seconds 5
    `$left = Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" | Where-Object { `$_.CommandLine -like '*TVHelperKiosk*' }
  } while (`$left)
  if (Test-Path `$flag) { "`$(Get-Date -Format s) stopped by user"; break }
  "`$(Get-Date -Format s) browser closed - restarting"
}
Stop-Transcript | Out-Null
"@
$stopper = @"
# IPTV kiosk stop - generated by setup_kiosk.ps1
New-Item -ItemType File -Force -Path (Join-Path '$Dir' 'stop.flag') | Out-Null
Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" |
  Where-Object { `$_.CommandLine -like '*TVHelperKiosk*' } |
  ForEach-Object { try { Invoke-CimMethod -InputObject `$_ -MethodName Terminate | Out-Null } catch {} }
"@
Set-Content -Encoding UTF8 -Path (Join-Path $Dir "kiosk.ps1") -Value $launcher
Set-Content -Encoding UTF8 -Path (Join-Path $Dir "kiosk_stop.ps1") -Value $stopper

if ($Preview) { Write-Host "Preview: $Dir 에 실행기만 만들었습니다."; exit 0 }

New-Shortcut $AutoLnk  (Join-Path $Dir "kiosk.ps1")
New-Shortcut $StartLnk (Join-Path $Dir "kiosk.ps1")
New-Shortcut $StopLnk  (Join-Path $Dir "kiosk_stop.ps1")

# ---- 업체 플레이어 잠시 멈춤 (지우지 않음) + 원래 전원 설정 백업 ----
Save-Power
$ux = $null
if ((Test-Path (Join-Path $UxDir "JobAlive.exe")) -or (Get-ChildItem -Path $Startup -Filter "*JobAlive*" -ErrorAction SilentlyContinue)) {
  $ux = Pause-Ux
}

# ---- 전원: 화면 꺼짐/절전 끔 (전원 연결 시) ----
try {
  powercfg /change monitor-timeout-ac 0 | Out-Null
  powercfg /change standby-timeout-ac 0 | Out-Null
  $power = "화면 꺼짐·절전 끔"
} catch { $power = "전원 설정 실패 (수동으로 '절전 안 함' 설정 필요)" }

Write-Host ""
Write-Host "설치 완료" -ForegroundColor Green
Write-Host "  TV 코드   : $Tv"
Write-Host "  주소      : $Url"
Write-Host "  브라우저  : $Browser"
Write-Host "  자동 시작 : $AutoLnk"
Write-Host "  전원      : $power"
if ($ux) {
  Write-Host "  업체 플레이어: 멈춤 (지우지 않음). 시작프로그램 바로가기 '$($ux.moved)' → $Backup" -ForegroundColor Yellow
  Write-Host "  PC 끄기   : $($ux.shut)"
  Write-Host "  원래대로  : 해제.bat 실행 → 업체 플레이어 복구"
}
Write-Host "  중지      : 바탕화면 [CNU IPTV 도우미 중지] (키보드로는 Ctrl+Alt+Del → 바탕화면에서 실행)"
Write-Host ""

if (-not $NoStart) {
  Start-Process -FilePath $Ps -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $Dir 'kiosk.ps1')`""
  Write-Host "지금 키오스크 화면을 띄웁니다."
}
