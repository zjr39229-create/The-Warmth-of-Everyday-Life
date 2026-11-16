// 应用注册表。
// 加一个新应用 = 新建一个目录 + 在这里 registerApp 一行，不用改内核。

const apps = [];

/**
 * @param {{ id: string, name: string, icon: string, render: Function }} def
 */
export function registerApp(def) {
  if (apps.some((a) => a.id === def.id)) return;
  apps.push(def);
}

export function getApps() {
  return apps.slice();
}

export function getApp(id) {
  return apps.find((a) => a.id === id) || null;
}
