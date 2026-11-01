import glob, docx, io, sys
files = glob.glob(r"C:\DSH\design\*.docx")
assert files, "no docx"
p = files[0]
d = docx.Document(p)
out = []
for para in d.paragraphs:
    t = para.text.strip()
    if t:
        out.append(t)
for i, tb in enumerate(d.tables):
    out.append(f"=== TABLE {i} ===")
    for row in tb.rows:
        out.append(" | ".join(c.text.strip().replace("\n", " ") for c in row.cells))
with io.open(r"C:\DSH\design\tools\handbook.txt", "w", encoding="utf-8") as f:
    f.write("\n".join(out))
print("OK", p, len(out), "blocks")
