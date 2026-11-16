import json, io
p = 'props.json'
d = json.load(io.open(p, encoding='utf-8'))
for it in d['props']:
    if it['id'] == 'PWR':
        it['dotPx'] = 2
        it['dotRatio'] = 1.3
json.dump(d, io.open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
print('PWR: dotPx=2 dotRatio=1.3')
