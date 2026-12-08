@echo off
chcp 65001 >nul
echo [대회] TV 홍보 도우미 - 이 미니PC를 TV 화면으로 설치합니다.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup_kiosk.ps1"
pause
