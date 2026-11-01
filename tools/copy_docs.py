import glob, shutil, os
site = r"C:\DSH\design\site"
docx = glob.glob(r"C:\DSH\design\*.docx")[0]
shutil.copy2(docx, os.path.join(site, "docs", "source", "handbook.docx"))
for src, dst in [
    (r"C:\DSH\design\tools\handbook.txt", os.path.join(site, "docs", "handbook.txt")),
    (r"C:\DSH\design\tools\prepare_scene.py", os.path.join(site, "pipeline", "prepare_scene.py")),
    (r"C:\DSH\design\tools\comfy_gallery.py", os.path.join(site, "pipeline", "generate_gallery.py")),
    (r"C:\DSH\design\tools\read_docx.py", os.path.join(site, "pipeline", "read_docx.py")),
    (r"C:\DSH\design\How to use SHARP.txt", os.path.join(site, "docs", "source", "How-to-use-SHARP.txt")),
]:
    shutil.copy2(src, dst)
    print("copied", dst, os.path.getsize(dst))
