export type Stage = "corridor" | "blackout" | "market" | "ending" | "complete";
export type FocusId = "stall" | "street";
export interface FocusState {
  id: FocusId | null;
  strength: number;
}
const order: Stage[] = ["corridor", "blackout", "market", "ending", "complete"];
export function nextStage(stage: Stage): Stage {
  return order[Math.min(order.indexOf(stage) + 1, order.length - 1)];
}
export function canSend(text: string, composing: boolean): boolean {
  return !composing && text.trim().length > 0;
}
export function regionAt(yaw: number): FocusId | null {
  return yaw < -0.045 ? "stall" : yaw > 0.045 ? "street" : null;
}
