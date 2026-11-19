// 位置调参台（?tune=shift）：**视角**和**桌面静物**两组，完全解耦。
//
// 为什么分开：原来一个滑条同时推眼位和碗，调出来"人没正对着面"就只能整组挪。
// 现在两组各自有自己的基准，拖这边不会动那边。
//
// 单位：米，沿**桌子自己的两条轴**分解（yaw 44.5°，跟世界 xy 轴不平行）：
//   along  = 桌宽方向（原来拼桌那张的朝向）
//   across = 桌深方向（离人远近）
export const SHIFT_SCHEMA = {
  groups: [
    {
      name: '视角（人眼位）',
      items: [
        { type: 'note',
          text: '只动座位，不动桌上的东西。\n觉得"没正对着面"就拖这里 —— 眼位横移会改变碗在画面里的方位。' },
        { path: 'eyeShift.along', label: '左右（桌宽）', min: -0.8, max: 0.8, step: 0.005, fmt: 3, unit: 'm' },
        { path: 'eyeShift.across', label: '前后（桌深）', min: -0.8, max: 0.8, step: 0.005, fmt: 3, unit: 'm',
          hint: '正值往桌子对面走（远），负值往自己怀里收（近）' },
      ],
    },
    {
      name: '桌面静物',
      items: [
        { type: 'note',
          text: '碗（含面/汤）、纸巾、手机、充电宝、料碟 —— 五件整体平移，\n它们彼此的相对关系不变；交互锚点会跟着一起走。' },
        { path: 'propShift.along', label: '左右（桌宽）', min: -0.8, max: 0.8, step: 0.005, fmt: 3, unit: 'm' },
        { path: 'propShift.across', label: '前后（桌深）', min: -0.8, max: 0.8, step: 0.005, fmt: 3, unit: 'm' },
      ],
    },
    {
      name: '单个物件（充电宝 / 手机）',
      items: [
        { type: 'note',
          text: '在"整组平移"之上再单独挪一件，别的物件不动。\n换了新充电宝（厚 20 mm）以后，手机要跟着抬 —— 拖下面那个「高度」。' },
        { path: 'itemShift.PWR.along', label: '充电宝·左右', min: -0.15, max: 0.15, step: 0.001, fmt: 3, unit: 'm' },
        { path: 'itemShift.PWR.across', label: '充电宝·前后', min: -0.15, max: 0.15, step: 0.001, fmt: 3, unit: 'm' },
        { path: 'itemShift.PWR.up', label: '充电宝·高度', min: -0.05, max: 0.08, step: 0.001, fmt: 3, unit: 'm',
          hint: '沿世界 UP（真正的竖直方向，不是世界 y）' },
        { path: 'itemShift.PHN.along', label: '手机·左右', min: -0.15, max: 0.15, step: 0.001, fmt: 3, unit: 'm' },
        { path: 'itemShift.PHN.across', label: '手机·前后', min: -0.15, max: 0.15, step: 0.001, fmt: 3, unit: 'm' },
        { path: 'itemShift.PHN.up', label: '手机·高度', min: -0.05, max: 0.08, step: 0.001, fmt: 3, unit: 'm',
          hint: '手机是"扣在充电宝上"的：换更厚的充电宝就把它抬起来，别让它陷进去' },
      ],
    },
  ],
};
