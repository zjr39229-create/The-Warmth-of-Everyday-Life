// 「眼睛现在在哪」的注入点。
//
// 为什么单独一个模块，而不是把 view 传进 props/motion 参数：
//   motion 是数据驱动创建出来的（props.json 的 "motion": {name, params}），它**拿不到**
//   main.js 里那个 View；但"转头看镜头"这件事又必须知道镜头在哪。
//   于是这里只留一个函数指针：main.js 在 view 建好之后 setEyeSource(() => view.eye)，
//   motion 每帧 currentEye() 取一次。既没有全局可变状态，也不用改 createMotion 的签名。
//
// 取不到（没注入 / 还没 boot 完）就返回 null —— 调用方必须能接受"这一帧不知道镜头在哪"。
let src = null;
/** 另一路来源：按 id 取"某个 NPC 的头在哪"（world 空间）。 */
let lookSrc = null;

/** @param {() => ({x:number,y:number,z:number}|null)} fn 返回 world 空间的眼位 */
export function setEyeSource(fn) { src = fn; }

/**
 * 注入"按 id 取另一个 NPC 的头"的后备源（main.js 在 boot 时给）。
 * 为什么和眼位分开：motion 有时要看的不是镜头，而是**场景里的另一个人**
 * （黄袄姑娘发呆时望着煮面阿姨）。写成固定抬头角会在阿姨挪位/换人之后失效，
 * 所以这里只留一个查表函数，角度每帧现算。
 * @param {(id:string) => ({x:number,y:number,z:number}|null)} fn
 */
export function setLookTargetSource(fn) { lookSrc = fn; }

/** 当前眼位（world 空间，**只读，别改它**）。没有来源时返回 null。 */
export function currentEye() {
  return src ? src() : null;
}

/** 某个 NPC 的头（world 空间，只读）。没有注入 / 查不到 / 那个 id 不在场 → null。 */
export function lookTarget(id) {
  if (!lookSrc || !id) return null;
  try { return lookSrc(id); } catch { return null; }
}
