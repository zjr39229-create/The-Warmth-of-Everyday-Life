import zipfile, glob, re, io
p = glob.glob(r"C:\DSH\design\*.docx")[0]
z = zipfile.ZipFile(p)
names = z.namelist()
with io.open(r"C:\DSH\design\tools\document.xml", "w", encoding="utf-8") as f:
    f.write(z.read("word/document.xml").decode("utf-8"))
print("media:", [n for n in names if "media" in n])
print("names:", names)
