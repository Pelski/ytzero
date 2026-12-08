/**
 * Per-profile card material: how cards and panels are drawn (a translucent
 * glass, a smoked or pearly sheen, brushed metal, ...). `default` is the flat
 * look the application has always had. The id is stored and used verbatim in
 * the `data-surface-material` attribute, so only the exact ids below are valid.
 */
export const SURFACE_MATERIALS = ["default", "crystal", "frost", "dew", "silk", "smoke", "ember", "nacre", "onyx", "brushed"] as const;
export type SurfaceMaterial = (typeof SURFACE_MATERIALS)[number];

export const DEFAULT_SURFACE_MATERIAL: SurfaceMaterial = "default";

export function isSurfaceMaterial(value: unknown): value is SurfaceMaterial {
  return typeof value === "string" && (SURFACE_MATERIALS as readonly string[]).includes(value);
}

/** Stored or restored values that are not a known material fall back to `default`. */
export function normalizeSurfaceMaterial(value: unknown): SurfaceMaterial {
  return isSurfaceMaterial(value) ? value : DEFAULT_SURFACE_MATERIAL;
}
