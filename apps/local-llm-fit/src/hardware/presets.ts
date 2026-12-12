import { PROFILE_DISK_GB } from "../fit/constants"
import type { BudgetInput } from "../fit/budget"

export type Preset = {
  id: string
  label: string
  /** Every built-in preset is simulated hardware, not a detection of this machine. */
  simulated: true
  input: BudgetInput
}

/**
 * uai/detect.py PROFILES["rtx3060"]: Windows, 32 GB RAM, RTX 3060 12 GB, 500 GB free disk.
 * Desktop reserve is the Windows floor (1.0 GB) because used VRAM is not measured on a preset.
 * Budget is 11 GB.
 */
export const RTX_3060_PRESET: Preset = {
  id: "rtx3060",
  label: "RTX 3060 12 GB",
  simulated: true,
  input: {
    os: "windows",
    ramGb: 32,
    vramGb: 12,
    vramUsedGb: null,
    freeDiskGb: PROFILE_DISK_GB,
    appleSilicon: false,
    modeOverride: null,
  },
}

/**
 * Dean's machine: 64 GB RAM, Linux. The GPU is unknown, so VRAM is left blank.
 * Blank VRAM derives CPU mode: 60% of 64 GB = 38.4 GB. Free disk is unknown and does not block.
 */
export const DEAN_PRESET: Preset = {
  id: "dean",
  label: "Dean's rig: 64 GB RAM",
  simulated: true,
  input: {
    os: "linux",
    ramGb: 64,
    vramGb: null,
    vramUsedGb: null,
    freeDiskGb: null,
    appleSilicon: false,
    modeOverride: null,
  },
}

export const PRESETS: Preset[] = [RTX_3060_PRESET, DEAN_PRESET]
