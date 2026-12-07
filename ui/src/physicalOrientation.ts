export type PhysicalOrientation = "portrait" | "landscape";

/** Project gravity onto the screen axes; ignore flat devices and diagonal jitter. */
export function physicalOrientation(beta: number | null, gamma: number | null): PhysicalOrientation | null {
  if (beta === null || gamma === null || !Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
  const radians = Math.PI / 180;
  const x = Math.abs(Math.cos(beta * radians) * Math.sin(gamma * radians));
  const y = Math.abs(Math.sin(beta * radians));
  if (x >= 0.75 && y <= 0.5) return "landscape";
  if (y >= 0.75 && x <= 0.5) return "portrait";
  return null;
}
