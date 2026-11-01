import os, zipfile
site = r"C:\DSH\design\site"
out_dir = r"C:\DSH\design\deliverables"
os.makedirs(out_dir, exist_ok=True)
out = os.path.join(out_dir, "shijing-yanhuo-source.zip")
skip_dirs = {"node_modules", "dist", ".vite", ".git"}
count = 0
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for base, dirs, files in os.walk(site):
        dirs[:] = [d for d in dirs if d not in skip_dirs]
        rel_base = os.path.relpath(base, site)
        for f in files:
            if f in {"package-lock.json"}:
                continue
            p = os.path.join(base, f)
            rel = os.path.normpath(os.path.join(rel_base, f)) if rel_base != "." else f
            z.write(p, os.path.join("shijing-yanhuo", rel))
            count += 1
print("zipped", count, "files ->", out, round(os.path.getsize(out) / 1024 / 1024, 2), "MB")
with zipfile.ZipFile(out) as z:
    print("test:", z.testzip())
    names = z.namelist()
    for k in ["shijing-yanhuo/README.md", "shijing-yanhuo/src/main.js", "shijing-yanhuo/public/assets/scenes/chongqing_shancheng.bin", "shijing-yanhuo/docs/self-check.md"]:
        print(k, k in names)
