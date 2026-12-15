/** Constants copied from uai at 0d7c7959d86e98bacabc4623c743ae481bc9a73b. */

/** uai/fit.py LADDER */
export const LADDER = ["Q4_K_M", "Q3_K_M", "IQ3_M", "Q2_K"] as const

/** uai/fit.py OVERHEAD_GB — used when KV cost is not known. */
export const OVERHEAD_GB = 1.5

/** uai/fit.py BASE_OVERHEAD_GB — compute buffers when KV cost is known. */
export const BASE_OVERHEAD_GB = 1.0

/** uai/fit.py MIN_CTX */
export const MIN_CTX = 8192

/** uai/fit.py CTX_STEPS, largest first. */
export const CTX_STEPS = [65536, 32768, 16384, 8192] as const

/** uai/fit.py DISK_SPARE_GB */
export const DISK_SPARE_GB = 5.0

/** uai/fit.py SLOW_RAM_SHARE */
export const SLOW_RAM_SHARE = 0.5

/** uai/fit.py NEAR_TIE */
export const NEAR_TIE = 0.02

/** uai/fit.py WEAK_NATINT */
export const WEAK_NATINT = 0.25

/** uai/fit.py _EPS */
export const EPS = 1e-9

/** uai/detect.py MIN_GPU_GB */
export const MIN_GPU_GB = 4.0

/** uai/detect.py UNIFIED_SHARE */
export const UNIFIED_SHARE = 0.75

/** uai/detect.py CPU_SHARE */
export const CPU_SHARE = 0.6

/** uai/detect.py DESKTOP_RESERVE_GB. Other operating systems use 0. */
export const DESKTOP_RESERVE_GB = { windows: 1.0, linux: 0.5 } as const

/** uai/kv.py EST_KB_PER_TOKEN_PER_B */
export const EST_KB_PER_TOKEN_PER_B = 16.0

/** uai/kv.py DEFAULT_PARAMS_B */
export const DEFAULT_PARAMS_B = 8.0

/** uai/detect.py PROFILE_DISK_GB — the rtx3060 simulated profile's free disk. */
export const PROFILE_DISK_GB = 500
