import os, zipfile
site = r"C:\DSH\design\site"
out_dir = r"C:\DSH\design\deliverables"
os.makedirs(out_dir, exist_ok=True)

# 1) source archive
out = os.path.join(out_dir, "shijing-yanhuo-source.zip")
skip_dirs = {"node_modules", "dist", ".vite", ".git"}
count = 0
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for base, dirs, files in os.walk(site):
        dirs[:] = [d for d in dirs if d not in skip_dirs]
        rel_base = os.path.relpath(base, site)
        for f in files:
            if f == "package-lock.json":
                continue
            p = os.path.join(base, f)
            rel = os.path.normpath(os.path.join(rel_base, f)) if rel_base != "." else f
            z.write(p, os.path.join("site", rel))
            count += 1
print("source:", count, "files,", round(os.path.getsize(out) / 1024 / 1024, 2), "MB")

# 2) ready-to-serve production archive
dist = os.path.join(site, "dist")
out2 = os.path.join(out_dir, "shijing-yanhuo-dist.zip")
count2 = 0
with zipfile.ZipFile(out2, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for base, dirs, files in os.walk(dist):
        for f in files:
            p = os.path.join(base, f)
            rel = os.path.relpath(p, dist)
            z.write(p, rel)
            count2 += 1
print("dist:", count2, "files,", round(os.path.getsize(out2) / 1024 / 1024, 2), "MB")

for p in (out, out2):
    with zipfile.ZipFile(p) as z:
        print(os.path.basename(p), "testzip=", z.testzip())
