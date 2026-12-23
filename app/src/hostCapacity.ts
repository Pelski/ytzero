import { readFileSync } from "node:fs";
import { arch, availableParallelism } from "node:os";

/** CPUs this process may use: the container's CPU limit (cgroup v2) when lower than the visible cores. */
export function usableCpus(cpuMax = readCgroupCpuMax(), cores = availableParallelism()): number {
  const [quota, period] = (cpuMax ?? "").trim().split(/\s+/);
  const limit = quota && quota !== "max" && Number(period) > 0 ? Number(quota) / Number(period) : Infinity;
  return Math.max(1, Math.min(cores, Number.isFinite(limit) ? Math.ceil(limit) : cores));
}

function readCgroupCpuMax(): string | null {
  try {
    return readFileSync("/sys/fs/cgroup/cpu.max", "utf8");
  } catch {
    return null;
  }
}

/**
 * Small servers (two cores, or an ARM board such as a Raspberry Pi with up to
 * four) where background media work is noticeable. Optional heavy features
 * start switched off there.
 */
export function isLowPowerHost(cpus = usableCpus(), architecture = arch()): boolean {
  return cpus <= 2 || ((architecture === "arm" || architecture === "arm64") && cpus <= 4);
}
