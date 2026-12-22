"""Contact sheets: python3 sheet.py <out-name> <Screen> <Screen> ... (up to 4 per sheet, 2 x 2)."""
import os, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
out, names = sys.argv[1], sys.argv[2:]
cells = "".join(f'<figure><img src="file://{HERE}/shots/{n}.png"><figcaption>{n}</figcaption></figure>' for n in names)
html = f'<body style="margin:0;background:#888"><style>figure{{margin:0;position:relative;float:left;width:960px}}img{{width:960px;display:block}}figcaption{{position:absolute;left:0;top:0;background:#000;color:#fff;font:600 14px sans-serif;padding:2px 6px}}</style>{cells}</body>'
p = os.path.join(HERE, "shots", "_sheet.html")
open(p, "w").write(html)
rows = (len(names) + 1) // 2
with tempfile.TemporaryDirectory() as ud:
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--user-data-dir={ud}", f"--window-size=1920,{rows * 600}",
                    f"--screenshot={HERE}/shots/_{out}.png", "file://" + p], capture_output=True, timeout=90)
print("ok", out)
