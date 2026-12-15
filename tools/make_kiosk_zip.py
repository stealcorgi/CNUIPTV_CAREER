"""kiosk/ 설치 파일을 docs/CNU_IPTV_TV_install.zip 으로 묶는다. kiosk/ 를 고칠 때마다 다시 실행.
Windows 줄바꿈(CRLF)으로 맞춘다: LF 이면 한글이 든 설치.bat 이 오류 문구를 낸다.
실행: python tools/make_kiosk_zip.py"""
import pathlib, zipfile
root = pathlib.Path(__file__).resolve().parent.parent
out = root / 'docs' / 'CNU_IPTV_TV_install.zip'
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for n in ('설치.bat', '해제.bat', 'setup_kiosk.ps1'):
        b = (root / 'kiosk' / n).read_bytes().replace(b'\r\n', b'\n').replace(b'\n', b'\r\n')
        z.writestr('CNU_IPTV_TV설치/' + n, b)
print(out, out.stat().st_size, 'bytes')
