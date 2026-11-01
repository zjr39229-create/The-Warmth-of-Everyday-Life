"""Batch-generate gallery detail images with the Qwen-Image 2.1 text-to-image graph.

The workflow is a hand-written API graph equivalent to the ComfyUI desktop
template `image_qwen_image_2_1_t2i.json` (whose main body is a subgraph):
UNETLoader -> TextEncodeQwenImage21 -> KSampler -> VAEDecode -> SaveImage.
"""
import json
import os
import time
import urllib.request
import uuid

from PIL import Image

HOST = "http://127.0.0.1:8188"
OUT_DIR = r"C:\DSH\design\site\public\assets\gallery"
OUTPUT_DIR = r"C:\Users\ai_admin\AppData\Local\Comfy-Desktop\ComfyUI-Shared\output"
os.makedirs(OUT_DIR, exist_ok=True)

SHARED = "Photorealistic editorial travel photograph, warm humanistic documentary mood, natural available light, subtle 35mm film grain, shallow depth of field, highly detailed, no readable text, no watermark, no logo. "

ITEMS = [
    ("chongqing_shancheng", "food", "Close-up of a bowl of Chongqing douhua, silken tofu pudding in bright red chili oil with chopped scallions and a spoon of steamed rice, on a worn dark wooden table beside a chipped blue-rimmed bowl. Steam curls in warm amber lantern light; blurred stone steps and old timber houses of Shancheng Lane at blue-hour dusk in the background. 50mm lens, f/2.0."),
    ("chongqing_shancheng", "people", "Candid documentary portrait of an elderly Chongqing couple running a tiny street-food stall in Shancheng Lane at night. The woman stirs a steaming pot, the man laughs while wiping a bowl; worn aprons, deep wrinkles, warm tungsten bulb above, blue dusk and city bokeh behind. 35mm lens."),
    ("chongqing_shancheng", "place", "Mossy stone staircase winding between timber houses and banyan roots in Shancheng Lane, Chongqing at blue hour. Warm yellow lanterns glow under tiled eaves, wet steps reflect the light, distant illuminated high-rises fade into river haze. No people. 35mm lens."),

    ("chengdu_yulin", "food", "Close-up of a bowl of Chengdu dan dan noodles in a chipped celadon bowl: red chili oil, minced pork, crushed peanuts and scallions, chopsticks resting on the rim. Bamboo table, steam, dappled late-afternoon sunlight through plane-tree leaves. 50mm lens, f/2.0."),
    ("chengdu_yulin", "people", "Candid portrait of an elderly Chengdu teahouse owner pouring jasmine tea from a long-spout copper kettle into a covered porcelain cup. Bamboo armchairs and small wooden tables under plane trees, golden afternoon light, a few blurred patrons in the background. 35mm lens."),
    ("chengdu_yulin", "place", "Row of empty bamboo chairs and small wooden tea tables under a canopy of plane trees on Yulin West Road, Chengdu. Dappled golden late-afternoon light on the pavement, old low-rise shopfronts, a bicycle leaning against a tree. No people. 35mm lens."),

    ("changsha_taiping", "food", "Close-up of Changsha stinky tofu being lifted from a black iron wok with chopsticks, golden crisp cubes, red chili sauce, minced garlic and scallions, thick steam rising. Night market stall with red lantern bokeh in the background, warm orange light. 50mm lens, f/1.8."),
    ("changsha_taiping", "people", "Candid rainy-night portrait of a young street vendor in a padded jacket tending a sugar-oil rice cake stall under red lanterns on Taiping Old Street, Changsha. Steam and drizzle, warm orange glow on her face, blurred umbrellas and wet flagstones behind. 35mm lens."),
    ("changsha_taiping", "place", "Wet flagstone alley of Taiping Old Street, Changsha at night after rain, rows of red lanterns reflecting in the puddles, weathered white-and-grey shopfronts with dark wooden signs, light mist, no people. 35mm lens, deep blue shadows and warm amber light."),

    ("xian_huimin", "food", "Close-up of cumin lamb skewers grilling over glowing charcoal in Xi'an's Muslim Quarter, fat sizzling, chili and cumin dust, wisps of smoke, blurred warm hanging bulbs and food stalls at dusk behind. 50mm lens, f/2.0."),
    ("xian_huimin", "people", "Candid portrait of a Hui street-food vendor in a white cap handing a freshly made roujiamo across a worn counter in Xi'an's Muslim Quarter. Warm bare bulbs, blue dusk smoke, grey brick wall, blurred crowd. 35mm lens."),
    ("xian_huimin", "place", "Ornate wooden archway with upturned eaves at the end of Xi'an's Muslim Quarter food street at dusk. Grey brick and dark timber buildings, warm hanging bulbs, blue smoke, wet stone pavement, crowd silhouettes, deep blue sky. 35mm lens."),

    ("guangzhou_enning", "food", "Close-up of Cantonese dim sum in bamboo steamers: translucent har gow, siu mai with roe, a pot of tea, steam rising. Worn white marble table, morning sunlight through a qilou arcade, soft gold highlights. 50mm lens, f/2.0."),
    ("guangzhou_enning", "people", "Candid portrait of an elderly Cantonese man reading a newspaper at a small table in a qilou arcade teahouse on Enning Road, Guangzhou. Morning sun rakes across weathered cream walls, a bamboo steamer and teapot on the table, bicycles blurred behind. 35mm lens."),
    ("guangzhou_enning", "place", "Weathered cream and ochre qilou arcade columns on Enning Road, Guangzhou in early morning. Banyan roots grip the pillars, wet pavement after rain, low golden sunlight, gentle haze, a single bicycle. No people. 35mm lens."),
]


def workflow(prompt, seed, prefix):
    return {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "qwen_image_2.1_int8_convrot.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen3vl_8b_int8_convrot.safetensors", "type": "qwen_image", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": "qwen_image_2.1_vae_bf16.safetensors"}},
        "4": {"class_type": "TextEncodeQwenImage21", "inputs": {"clip": ["2", 0], "prompt": SHARED + prompt, "negative_prompt": "", "resolution": 1024}},
        "5": {"class_type": "EmptyLatentImage", "inputs": {"width": 1024, "height": 1024, "batch_size": 1}},
        "6": {"class_type": "KSampler", "inputs": {"model": ["1", 0], "seed": seed, "steps": 26, "cfg": 1, "sampler_name": "euler", "scheduler": "simple", "positive": ["4", 0], "negative": ["4", 1], "latent_image": ["5", 0], "denoise": 1}},
        "7": {"class_type": "VAEDecode", "inputs": {"samples": ["6", 0], "vae": ["3", 0]}},
        "8": {"class_type": "SaveImage", "inputs": {"images": ["7", 0], "filename_prefix": prefix}},
    }


def post(path, payload):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(HOST + path, data=data, headers={"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req, timeout=30).read().decode("utf-8"))


def get(path):
    return json.loads(urllib.request.urlopen(HOST + path, timeout=30).read().decode("utf-8"))


def main():
    pending = []
    for i, (sid, kind, prompt) in enumerate(ITEMS):
        prefix = f"sjgal_{sid}_{kind}"
        wf = workflow(prompt, 100000 + i * 7717, prefix)
        res = post("/prompt", {"prompt": wf, "client_id": str(uuid.uuid4())})
        pending.append((sid, kind, prefix, res["prompt_id"]))
        print("queued", sid, kind, res["prompt_id"], flush=True)

    done = 0
    started = time.time()
    while pending:
        time.sleep(4)
        still = []
        for sid, kind, prefix, pid in pending:
            hist = get(f"/history/{pid}")
            entry = hist.get(pid)
            if not entry:
                still.append((sid, kind, prefix, pid))
                continue
            outputs = entry.get("outputs", {})
            imgs = []
            for node in outputs.values():
                imgs.extend(node.get("images", []))
            if not imgs:
                print("no image for", sid, kind, flush=True)
                done += 1
                continue
            src = os.path.join(OUTPUT_DIR, imgs[0].get("subfolder", ""), imgs[0]["filename"])
            dst = os.path.join(OUT_DIR, f"{sid}-{kind}.jpg")
            im = Image.open(src).convert("RGB")
            im.save(dst, quality=88, optimize=True)
            print("saved", dst, im.size, f"({time.time()-started:.0f}s)", flush=True)
            done += 1
        pending = still
    print("ALL DONE", done, f"in {time.time()-started:.0f}s", flush=True)


if __name__ == "__main__":
    main()
