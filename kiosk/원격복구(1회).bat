@echo off
chcp 65001 >nul
rem [원격 복구용] 우리 키오스크를 끄고 업체 플레이어(UXBuilder)를 원래대로 되돌린다.
rem  1) 이 파일을 원격 PC의 시작프로그램 폴더에 복사
rem  2) 원격 PC 다시 시작 → 켜지면서 복구가 한 번 실행되고 이 파일은 스스로 지워짐
rem  3) 확인: D:\TVHelper\remove.log , 시작프로그램 폴더에 'JobAlive - 바로 가기' 가 돌아왔는지
powershell -NoProfile -ExecutionPolicy Bypass -File "D:\TVHelper\kiosk\setup_kiosk.ps1" -Remove > "D:\TVHelper\remove.log" 2>&1
del "%~f0"
