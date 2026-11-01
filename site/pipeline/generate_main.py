"""Reproduce the five main street photographs with Qwen-Image 2.1 (ComfyUI API).

The ComfyUI desktop template `image_qwen_image_2_1_t2i.json` wraps its sampler in
a subgraph. This script submits the equivalent flat API graph directly:

  UNETLoader(qwen_image_2.1_int8_convrot)
    -> TextEncodeQwenImage21(qwen3vl_8b clip, prompt)
    -> KSampler(euler / simple / cfg 1 / 26 steps)
    -> VAEDecode(qwen_image_2.1_vae_bf16)
    -> SaveImage

Usage:  python pipeline/generate_main.py
Then run SHARP on public/assets/images/<id>.png (see pipeline/sharp_batch.ps1).
"""
import json
import os
import time
import urllib.request
import uuid

from PIL import Image

HOST = "http://127.0.0.1:8188"
OUTPUT_DIR = r"C:\Users\ai_admin\AppData\Local\Comfy-Desktop\ComfyUI-Shared\output"
IMAGE_DIR = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "images")
os.makedirs(IMAGE_DIR, exist_ok=True)

PROMPTS = {
    "chongqing_shancheng": (
        20261020,
        "Photorealistic travel photograph, eye-level view looking straight down a narrow steep stone-step alley in Chongqing's Shancheng Lane at blue-hour dusk. The lane runs directly away from the camera with a centered vanishing point, wet slate steps, old brick and timber houses with tiled eaves on both sides, warm amber lanterns and softly glowing shop signs, steam rising from a small tofu pudding stall, a huge banyan tree canopy overhead, distant illuminated high-rises and river haze, a few pedestrians with umbrellas seen from behind, cinematic warm-cool contrast, 35mm lens, deep depth of field, highly detailed, natural film grain, gentle vignette. No text, no watermark."
    ),
    "chengdu_yulin": (
        810234,
        "Photorealistic street photograph, eye-level straight-on view down Yulin West Road in Chengdu during golden late afternoon. A narrow asphalt lane runs directly away from the camera with a centered vanishing point, lined on both sides by lush plane trees, low two-story 1990s shopfronts, a corner teahouse with bamboo chairs, a small Sichuan restaurant with red plastic stools and steam, bicycles and a parked scooter, dappled sunlight through leaves, warm tungsten glow from windows, a few locals chatting, 35mm lens, deep depth of field, subtle film grain, natural warm color, no readable text, no watermark."
    ),
    "changsha_taiping": (
        520131,
        "Photorealistic night street photograph, eye-level straight-on view of Taiping Old Street in Changsha, a narrow historic pedestrian lane running directly away from the camera with a centered vanishing point. Dense warm red lanterns strung overhead, weathered white-and-grey shopfronts with dark wooden signs, street food stalls steaming with stinky tofu and sugar-oil rice cakes, glowing orange light, light rain wetting the flagstones into reflections, bustling crowd silhouettes with umbrellas, a distant wooden archway, cinematic warm amber and deep teal, 35mm lens, deep depth of field, subtle film grain, no readable text, no watermark."
    ),
    "xian_huimin": (
        194910,
        "Photorealistic dusk photograph, eye-level straight-on view of Xi'an Muslim Quarter food street, a busy narrow lane running directly away from the camera with a centered vanishing point. An ornate Chinese wooden archway with upturned eaves at the far end, rows of food stalls with lamb skewers, persimmon cakes and steaming pots, warm hanging bulbs, blue smoke drifting, grey brick and dark timber buildings, wet stone pavement, crowd of eaters, warm amber and deep blue dusk, 35mm lens, deep depth of field, subtle film grain, no readable text, no watermark."
    ),
    "guangzhou_enning": (
        720618,
        "Photorealistic early morning photograph, eye-level straight-on view of Enning Road in Guangzhou's Xiguan old town, a tree-lined lane with traditional qilou arcades running directly away from the camera with a centered vanishing point. Warm low sunlight raking across weathered cream and ochre facades, wooden shuttered windows, a dim sum shop venting steam from bamboo steamers, a few elderly residents, bicycles, banyan trees, wet pavement after rain, gentle haze, 35mm lens, deep depth of field, subtle film grain, natural warm color, no readable text, no watermark."
    ),
}


def workflow(prompt, seed, sid):
    return {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "qwen_image_2.1_int8_convrot.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen3vl_8b_int8_convrot.safetensors", "type": "qwen_image", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": "qwen_image_2.1_vae_bf16.safetensors"}},
        "4": {"class_type": "TextEncodeQwenImage21", "inputs": {"clip": ["2", 0], "prompt": prompt, "negative_prompt": "", "resolution": 1024}},
        "5": {"class_type": "EmptyLatentImage", "inputs": {"width": 1280, "height": 864, "batch_size": 1}},
        "6": {"class_type": "KSampler", "inputs": {"model": ["1", 0], "seed": seed, "steps": 26, "cfg": 1, "sampler_name": "euler", "scheduler": "simple", "positive": ["4", 0], "negative": ["4", 1], "latent_image": ["5", 0], "denoise": 1}},
        "7": {"class_type": "VAEDecode", "inputs": {"samples": ["6", 0], "vae": ["3", 0]}},
        "8": {"class_type": "SaveImage", "inputs": {"images": ["7", 0], "filename_prefix": f"main_{sid}"}},
    }


def post(path, payload):
    req = urllib.request.Request(HOST + path, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req, timeout=30).read().decode())


def get(path):
    return json.loads(urllib.request.urlopen(HOST + path, timeout=30).read().decode())


def main():
    pending = []
    for sid, (seed, prompt) in PROMPTS.items():
        wf = workflow(prompt, seed, sid)
        res = post("/prompt", {"prompt": wf, "client_id": str(uuid.uuid4())})
        pending.append((sid, res["prompt_id"]))
        print("queued", sid, res["prompt_id"], flush=True)
    while pending:
        time.sleep(4)
        still = []
        for sid, pid in pending:
            entry = get(f"/history/{pid}").get(pid)
            if not entry:
                still.append((sid, pid))
                continue
            imgs = [i for node in entry.get("outputs", {}).values() for i in node.get("images", [])]
            if imgs:
                src = os.path.join(OUTPUT_DIR, imgs[0].get("subfolder", ""), imgs[0]["filename"])
                dst = os.path.join(IMAGE_DIR, f"{sid}.png")
                Image.open(src).convert("RGB").save(dst, quality=94)
                print("saved", dst, flush=True)
            else:
                print("no image", sid, flush=True)
        pending = still
    print("done", flush=True)


if __name__ == "__main__":
    main()
