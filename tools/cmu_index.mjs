// 抓 CMU mocap 库的"按动作分类"索引，导出 out/cmu-index.json
//   node tools/cmu_index.mjs
// 页面格式（一个 subject 一块）：
//   Trial # Subject 16 - Motion Description 8 run/jog, sudden stop 35 run/jog 36 run/jog ...
// 即：块首是"<trial> <desc>"，其后是连续若干 "<trial> <desc>"，中间没有重复的 "Trial # Subject"。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'out/cmu-index.json');

async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'walking-lab/1.0' } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return await r.text();
}

/** 把一个 subject 块的描述串切成 [{trial, desc}] */
function splitTrials(firstTrial, rest) {
  const out = [{ trial: firstTrial, desc: '' }];
  // 在 " 数字 + 空格 + 字母" 处切；数字后面不能紧跟 '-'（避免 "90-degree" 被当成 trial 号）
  const parts = rest.split(/\s(?=\d{1,3}\s+[A-Za-z])/);
  const head = parts.shift() || '';
  out[0].desc = head.trim();
  for (const p of parts) {
    const m = /^(\d{1,3})\s+([\s\S]*)$/.exec(p.trim());
    if (!m) continue;
    out.push({ trial: +m[1], desc: m[2].trim() });
  }
  return out.filter((t) => t.desc.length > 0);
}

function parse(html) {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const re = /Trial\s*#\s*Subject\s*(\d+)\s*-\s*Motion Description\s*(\d+)\s*([\s\S]*?)(?=Trial\s*#\s*Subject\s*\d+\s*-|$)/g;
  const out = [];
  let m;
  while ((m = re.exec(text))) {
    const subject = +m[1], firstTrial = +m[2], rest = m[3];
    for (const t of splitTrials(firstTrial, rest)) out.push({ subject, trial: t.trial, desc: t.desc.slice(0, 120).replace(/\s+/g, ' ') });
  }
  return out;
}

const all = [];
const cats = {};
for (let main = 1; main <= 4; main++) {
  for (let sub = 1; sub <= 8; sub++) {
    const url = `http://mocap.cs.cmu.edu/search.php?maincat=${main}&subcat=${sub}`;
    try {
      const html = await get(url);
      const items = parse(html);
      if (items.length) {
        cats[`${main}/${sub}`] = items.length;
        all.push(...items.map((i) => ({ ...i, cat: `${main}/${sub}` })));
        console.log(`cat ${main}/${sub}: ${items.length} trials`);
      }
    } catch (e) { console.log(`cat ${main}/${sub}: FAIL ${e.message}`); }
    await new Promise((r) => setTimeout(r, 150));
  }
}
const seen = new Map();
for (const it of all) {
  const id = `${it.subject}_${String(it.trial).padStart(2, '0')}`;
  if (!seen.has(id)) seen.set(id, { id, subject: it.subject, trial: it.trial, desc: it.desc, cats: [it.cat] });
  else if (!seen.get(id).cats.includes(it.cat)) seen.get(id).cats.push(it.cat);
}
const list = [...seen.values()].sort((a, b) => a.subject - b.subject || a.trial - b.trial);
const kw = (re) => list.filter((i) => re.test(i.desc));
const pick = {
  walk: kw(/walk/i),
  slowWalk: kw(/slow walk|stroll|leisurely|casual/i),
  run: kw(/run|jog/i),
  turn: kw(/turn|veer|pivot|circle|around/i),
  stopStart: kw(/stop|start|hesitat|stand up|sit down/i),
  uneven: kw(/uneven|obstacle|slope|stair/i),
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ generated: new Date().toISOString(), total: list.length, cats, list, pick }, null, 2));
console.log(`\n${list.length} unique trials → ${OUT}`);
for (const [k, v] of Object.entries(pick)) console.log(`  ${k}: ${v.length}`);
