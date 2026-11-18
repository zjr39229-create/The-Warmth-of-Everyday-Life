// 桌上小物件 + 眼位整体平移的调参台（?tune=shift）—— 纯数据 schema。
//
// 为什么单独一块：桌子本身不动，只挪「碗/纸巾/手机/充电宝」和座位；
// 位移沿**桌子自己的两条轴**分解（yaw 44.5°，跟世界 xy 轴不平行），单位是米。
export const SHIFT_SCHEMA = {
  groups: [
    {
      name: '桌上一组东西的整体平移',
      items: [
        { type: 'note',
          text: '桌子不动，动的是：碗（含面条/汤）、纸巾、手机、充电宝 + 人眼位。\n四件东西之间、以及它们和眼位的相对关系保持不变。' },
        { path: 'tableShift.along', label: '沿桌宽', min: -0.8, max: 0.8, step: 0.005, fmt: 3, unit: 'm',
          hint: '桌子的宽度方向（原来拼桌那张的朝向）。正负号看画面往哪边走' },
        { path: 'tableShift.across', label: '沿桌深', min: -0.8, max: 0.8, step: 0.005, fmt: 3, unit: 'm',
          hint: '桌子的进深方向（离人远近）' },
      ],
    },
  ],
};

export function makeShiftStatus() {
  return () => '';
}
