import type { I18nKey } from "./i18n";
import { DEFAULT_SURFACE_MATERIAL, isSurfaceMaterial, SURFACE_MATERIALS, type SurfaceMaterial } from "../../shared/surfaceMaterial";

export { DEFAULT_SURFACE_MATERIAL, SURFACE_MATERIALS, type SurfaceMaterial };

/** Rebuildable cache of the applied material so the first paint already has it; the setting is the source of truth. */
export const SURFACE_MATERIAL_STORAGE_KEY = "surfaceMaterial";

export const SURFACE_MATERIAL_COPY: Record<SurfaceMaterial, { label: I18nKey; hint: I18nKey }> = {
  default: { label: "surfaceMaterialDefault", hint: "surfaceMaterialDefaultHint" },
  crystal: { label: "surfaceMaterialCrystal", hint: "surfaceMaterialCrystalHint" },
  frost: { label: "surfaceMaterialFrost", hint: "surfaceMaterialFrostHint" },
  dew: { label: "surfaceMaterialDew", hint: "surfaceMaterialDewHint" },
  silk: { label: "surfaceMaterialSilk", hint: "surfaceMaterialSilkHint" },
  smoke: { label: "surfaceMaterialSmoke", hint: "surfaceMaterialSmokeHint" },
  ember: { label: "surfaceMaterialEmber", hint: "surfaceMaterialEmberHint" },
  nacre: { label: "surfaceMaterialNacre", hint: "surfaceMaterialNacreHint" },
  onyx: { label: "surfaceMaterialOnyx", hint: "surfaceMaterialOnyxHint" },
  brushed: { label: "surfaceMaterialBrushed", hint: "surfaceMaterialBrushedHint" },
};

/** The default material is the absence of the attribute, so the stylesheet's default tokens apply untouched. */
export function applySurfaceMaterial(value: unknown) {
  const material = isSurfaceMaterial(value) ? value : DEFAULT_SURFACE_MATERIAL;
  const root = document.documentElement;
  try { if (material === DEFAULT_SURFACE_MATERIAL) localStorage.removeItem(SURFACE_MATERIAL_STORAGE_KEY); else localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, material); } catch { /* storage unavailable */ }
  if (material === DEFAULT_SURFACE_MATERIAL) delete root.dataset.surfaceMaterial;
  else root.dataset.surfaceMaterial = material;
}

export function applyStoredSurfaceMaterial() {
  let stored: string | null = null;
  try { stored = localStorage.getItem(SURFACE_MATERIAL_STORAGE_KEY); } catch { /* storage unavailable */ }
  applySurfaceMaterial(stored);
}

/** Colour that tints the ambient glow behind glass materials. */
export function applyAmbientColor(color: string) {
  document.documentElement.style.setProperty("--app-icon-color", color);
}
