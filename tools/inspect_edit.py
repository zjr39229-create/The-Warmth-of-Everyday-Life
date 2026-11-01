import json, sys
sys.stdout.reconfigure(encoding="utf-8")
p = r"C:\Users\ai_admin\AppData\Local\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\user\default\workflows\image_qwen_image_2_1_image_edit.json"
d = json.load(open(p, encoding="utf-8"))
for sg in d.get("definitions", {}).get("subgraphs", []):
    print("==== SUBGRAPH", sg.get("id"), sg.get("name"))
    for n in sg.get("nodes", []):
        print("---", n.get("id"), n.get("type"), n.get("title"), "mode=", n.get("mode"))
        print("  widgets:", json.dumps(n.get("widgets_values"), ensure_ascii=False)[:500])
    print("  inputs:", json.dumps([{k: i.get(k) for k in ("name","type","label")} for i in sg.get("inputs", [])], ensure_ascii=False))
    print("  links:", json.dumps(sg.get("links"))[:2000])
for n in d.get("nodes", []):
    print("TOP", n.get("id"), n.get("type"), n.get("title"), json.dumps(n.get("widgets_values"), ensure_ascii=False)[:300])
