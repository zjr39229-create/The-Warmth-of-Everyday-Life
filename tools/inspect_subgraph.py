import json, sys
sys.stdout.reconfigure(encoding="utf-8")
p = r"C:\Users\ai_admin\AppData\Local\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\user\default\workflows\image_qwen_image_2_1_t2i.json"
d = json.load(open(p, encoding="utf-8"))
defs = d.get("definitions", {})
print("definitions keys:", defs.keys())
for sg in defs.get("subgraphs", []):
    print("==== SUBGRAPH", sg.get("id"), sg.get("name"))
    for n in sg.get("nodes", []):
        print("---", n.get("id"), n.get("type"), n.get("title"), "mode=", n.get("mode"))
        print("  widgets:", json.dumps(n.get("widgets_values"), ensure_ascii=False)[:600])
    print("  inputs:", json.dumps(sg.get("inputs"), ensure_ascii=False)[:1000])
    print("  outputs:", json.dumps(sg.get("outputs"), ensure_ascii=False)[:1000])
    print("  links:", sg.get("links"))
