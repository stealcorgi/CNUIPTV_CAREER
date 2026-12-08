# python -I tests/qr_cases.py out.json : reference matrices from the python qrcode library
import json, sys, qrcode, qrcode.util
from qrcode.constants import ERROR_CORRECT_L as L, ERROR_CORRECT_M as M, ERROR_CORRECT_Q as Q, ERROR_CORRECT_H as H
texts = ["https://capd.jnu.ac.kr/RecrProgram/RegProgram3.aspx?id=12345",
         "전남대학교 진로취업",
         "A", "https://example.com/" + "x" * 300, "https://example.com/" + "가" * 120]
out = []
for t in texts:
    for name, e in (("L", L), ("M", M), ("Q", Q), ("H", H)):
        for mask in (0, 3, 5, 7):
            q = qrcode.QRCode(error_correction=e, mask_pattern=mask, border=0)
            q.add_data(qrcode.util.QRData(t.encode("utf-8"), mode=qrcode.util.MODE_8BIT_BYTE))
            q.make(fit=True)
            rows = "\n".join("".join("1" if x else "0" for x in r) for r in q.modules)
            out.append({"text": t, "ecl": name, "mask": mask, "version": q.version, "rows": rows})
json.dump(out, open(sys.argv[1], "w", encoding="utf-8"), ensure_ascii=False)
print(len(out), "cases")
