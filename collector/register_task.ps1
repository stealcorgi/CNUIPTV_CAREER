<#
  [대회] CNU IPTV 도우미 — 사무실 PC 수집기를 Windows 작업으로 등록 (한 번만 실행)
  작업 이름: "[대회] IPTV Agent Collect"  — 운영 중인 IPTV 작업(IPTV Morning Update 등)과 이름·폴더가 다름
  매일 07:00~19:00, 5분마다 collect.py 실행. 로그인 게시판 업데이트 5분 전에 로그인이 풀려 있으면 학교 로그인 창을 띄운다. 확인할 게시판이 없으면 바로 끝난다(브라우저도 안 띄움).
  해제:  powershell -ExecutionPolicy Bypass -File register_task.ps1 -Remove
#>
param([switch]$Remove)
$Name = "[대회] IPTV Agent Collect"
if ($Remove) { schtasks /delete /f /tn $Name; exit }
$py = (Get-Command python -ErrorAction SilentlyContinue | Where-Object { $_.Source -notlike "*WindowsApps*" } | Select-Object -First 1).Source
if (-not $py) { $py = "$env:LOCALAPPDATA\Programs\Python\Python314\python.exe" }
$pyw = Join-Path (Split-Path $py) "pythonw.exe"
if (Test-Path $pyw) { $py = $pyw }                 # 창 없이 실행
$script = Join-Path $PSScriptRoot "collect.py"
schtasks /create /f /tn $Name /sc daily /st 07:00 /ri 5 /du 12:00 /tr "`"$py`" `"$script`""
if ($LASTEXITCODE -eq 0) { Write-Host "등록 완료: $Name (매일 07:00~19:00, 5분마다)" -ForegroundColor Green }
