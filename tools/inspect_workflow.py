import json, io, sys
sys.stdout.reconfigure(encoding="utf-8")
p = r"C:\Users\ai_admin\AppData\Local\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\user\default\workflows\image_qwen_image_2_1_t2i.json"
d = json.load(open(p, encoding="utf-8"))
print(d.keys())
for n in d.get("nodes", []):
    print("---", n.get("id"), n.get("type"), n.get("title"), "mode=", n.get("mode"))
    print("  inputs:", json.dumps(n.get("inputs"), ensure_ascii=False)[:800])
    print("  widgets:", json.dumps(n.get("widgets_values"), ensure_ascii=False)[:800])
    print("  outputs:", [o.get("name") for o in n.get("outputs", [])])
print("links sample:", d.get("links", [])[:10])
