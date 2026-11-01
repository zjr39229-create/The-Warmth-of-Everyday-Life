import zipfile, glob, os
p = glob.glob(r"C:\DSH\design\*.docx")[0]
z = zipfile.ZipFile(p)
os.makedirs(r"C:\DSH\design\tools\docx_media", exist_ok=True)
for n in z.namelist():
    if n.startswith("word/media/") and not n.endswith("/"):
        out = os.path.join(r"C:\DSH\design\tools\docx_media", os.path.basename(n))
        with open(out, "wb") as f:
            f.write(z.read(n))
        print(out, os.path.getsize(out))
