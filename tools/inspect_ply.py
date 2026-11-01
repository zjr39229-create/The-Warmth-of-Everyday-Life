import struct, numpy as np, sys, json
sys.stdout.reconfigure(encoding="utf-8")

path = r"C:\DSH\design\comfy.compare.b_temp_nikdt_00001_.ply"
with open(path, "rb") as f:
    header = b""
    while True:
        line = f.readline()
        header += line
        if line.strip() == b"end_header":
            break
    htxt = header.decode("ascii")
    print(htxt)

    # parse elements
    elems = []
    cur = None
    for line in htxt.splitlines():
        parts = line.split()
        if not parts:
            continue
        if parts[0] == "element":
            cur = {"name": parts[1], "count": int(parts[2]), "props": []}
            elems.append(cur)
        elif parts[0] == "property" and cur is not None:
            cur["props"].append((parts[1], parts[2]))

    def np_type(t):
        return {"float": "f4", "uint": "u4", "int": "i4", "uchar": "u1", "double": "f8", "short": "i2", "ushort": "u2"}[t]

    for e in elems:
        props = e["props"]
        dtype = np.dtype([(name, np_type(t)) for t, name in props])
        data = np.frombuffer(f.read(dtype.itemsize * e["count"]), dtype=dtype)
        e["data"] = data
        print(f"== {e['name']} {e['count']} loaded, bytes={dtype.itemsize * e['count']}")
        for name in dtype.names[:20]:
            arr = data[name].astype(np.float64)
            print(f"   {name:10s} min={arr.min():+.4f} max={arr.max():+.4f} mean={arr.mean():+.4f} std={arr.std():.4f}")
        if e["name"] == "extrinsic":
            print("extrinsic", data)
        if e["name"] == "intrinsic":
            print("intrinsic", data)
        if e["name"] == "image_size":
            print("image_size", data)
        if e["name"] == "disparity":
            print("disparity", data)
        if e["name"] == "frame":
            print("frame", data)
