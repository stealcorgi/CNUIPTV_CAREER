@echo off
chcp 65001 >nul
rem [원격 설치용] 화면이 업체 플레이어에 가려 바탕화면을 쓸 수 없을 때.
rem  1) kiosk 폴더를 원격 PC의 D:\TVHelper\kiosk 로 복사
rem  2) 이 파일을 원격 PC의 시작프로그램 폴더(…\Start Menu\Programs\Startup)에 복사
rem  3) 원격 PC 다시 시작 → 켜지면서 설치가 한 번 실행되고 이 파일은 스스로 지워짐
rem  TV 코드는 아래 한 줄만 바꾸세요 (관리 콘솔 ④ TV 편성에 먼저 등록)
set TV=LIB1
powershell -NoProfile -ExecutionPolicy Bypass -File "D:\TVHelper\kiosk\setup_kiosk.ps1" -Tv %TV% > "D:\TVHelper\install.log" 2>&1
del "%~f0"
