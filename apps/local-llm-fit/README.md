# Local LLM fit

A one-page explainer of the hardware-aware model picker in [all-uncensored-ai](https://github.com/51bodila/all-uncensored-ai) (`uai`, MIT). The bookmark that pointed here is [this post](https://x.com/0xCodila/status/2131089917497471386).

This is an independent visual reimplementation of uai’s published sizing rules. It does not install Ollama or models, does not download GGUF files, and does not run uai or any of its installers (`install.sh`, `install.ps1`, or otherwise).

## Run

From this folder:

```bash
bun install && bun run dev
```

Open the Vite URL it prints (the API listens on `127.0.0.1:8794` and Vite proxies `/api` there).

```bash
bun test
```

Tests do not need a GPU, Ollama, or the network.

## What the screen does

1. **Hardware.** VRAM, optional desktop VRAM use, RAM, free disk, OS, and mode. Mode is derived the way `uai/detect.py` `finish()` does, and you can override it. **Detect this machine** asks the Bun server to probe `nvidia-smi`, `/proc/meminfo`, and free disk on the Ollama models folder. A missing probe becomes a null, not an error. Each field is marked simulated, typed, detected, or blank.
2. **Presets, both simulated.** **RTX 3060 12 GB** is uai’s `rtx3060` profile (Windows, 12 GB VRAM, 32 GB RAM, 500 GB free disk). The Windows desktop floor is 1.0 GB, so the budget is 11 GB. **Dean’s rig: 64 GB RAM** is Linux with VRAM left blank, so it is CPU mode: 60% of 64 GB = 38.4 GB. Typing 4 GB or more of VRAM switches that preset to GPU mode.
3. **Budget.** Names the rule, for example `GPU: 12 − 1 GB desktop reserve (Windows floor) = 11 GB`.
4. **Memory bar.** For the selected model and quant, one bar per context step (8K, 16K, 32K, 64K): weights, 1.0 GB compute buffers, estimated KV, headroom inside the budget, and overflow past it. The budget is a solid line. In GPU mode a dashed line marks VRAM + 50% of RAM (uai’s “slow” line; this UI also says **tight**).
5. **Context.** The estimated-KV step search, and the live offline table (`left = budget − size − 1.5`), with the actual `left` value.
6. **Ranked table.** Snapshot models with kind, UGI, NatInt, answers/10, percentiles within kind, composite, best quant, file size, need at 8K, verdict, context, and a reason when it will not fit. **Show pairs** puts uncensored builds next to their original. Green **fits**, amber **tight (slow)**, red **won’t fit**. Click a name to draw its bar.
7. **Ollama.** If `http://127.0.0.1:11434` answers, the panel is **LIVE**: installed models, a speed test (`POST /api/generate`, `think: false`, `num_predict` 256, the uai speed prompt), and a streaming chat proxied by the Bun server. The browser never talks to Ollama directly. If Ollama is down, the benchmark and chat are a scripted **MOCK** stream. The mock token rate is an example, not a measurement, and it is not uai’s README figure.

## Rules, with sources

Re-read at build time from `https://github.com/51bodila/all-uncensored-ai` commit `0d7c7959d86e98bacabc4623c743ae481bc9a73b` (2026-12-11 01:26:36 +0200). That commit was still `HEAD` on 2026-12-12. Files: `uai/detect.py`, `uai/fit.py`, `uai/kv.py`, `uai/models.py`, `uai/ollama.py`, `uai/modelfile.py`, `data/models.json`. `data/models.sample.json` is fictitious and was not used. Refusal-test questions were not copied.

| Rule | Source | This demo |
| --- | --- | --- |
| GPU budget = summed VRAM of one vendor, minus `max(OS floor, measured use − Ollama’s own VRAM)`. Floor is 1.0 GB on Windows, 0.5 GB on Linux, 0 otherwise. A GPU under 4 GB is CPU mode. | `uai/detect.py` `finish`, `desktop_reserve` | Same. |
| Apple Silicon = 75% of RAM. CPU = 60% of RAM. | `UNIFIED_SHARE`, `CPU_SHARE` | Same. The Apple Silicon checkbox stands in for hardware this server cannot see. |
| Ladder `Q4_K_M`, `Q3_K_M`, `IQ3_M`, `Q2_K`. No ladder quant → the model’s own quants, biggest first. First **fits**, else first **slow**, else **won’t fit**. | `uai/fit.py` `best_quant`, `_candidates` | Same. **slow** is also labeled **tight**. |
| Unknown KV: need = file size + 1.5 GB. Known KV: file size + 1.0 GB + KV at 8K. | `need_gb` | Both. See the difference below. |
| Disk: unknown free space does not block. Otherwise free disk ≥ size + 5 GB. | `disk_ok` | Same. |
| **slow** only in GPU mode, when need ≤ VRAM + 50% of RAM. | `label_for` | Same. |
| Context, known KV: largest of 64K, 32K, 16K, 8K that fits; else 8K. Unknown KV: `left = budget − size − 1.5`, steps at 1, 3 and 6 GB. Comparisons use `− 1e-9`, so an exact boundary steps up. | `num_ctx_for` | Both are shown. The bar and the table follow the estimate. |
| Percentiles within kind, ties share the average rank. Composite = 0.5 × UGI percentile + 0.5 × NatInt percentile, missing score counts as 0, both missing → unscored. Rank fits, then slow, then no. Weak NatInt (percentile &lt; 0.25) is skipped unless nothing else fits. Near tie (0.02): a vision model swaps up. | `rank`, `pick` | Same, computed on this snapshot only, not on uai’s full list. |
| KV estimate: 16 KB per token per billion parameters (`int(16 × params × 1024)`), or 8.0 B if the count is missing. `gb = (bytes × num_ctx) / 1e9`. | `uai/kv.py` `estimate`, `gb_for` | Labeled **estimated** everywhere it appears. Not a measured GGUF size. |

### Difference from live `need_gb`

`uai/kv.py` documents the 16 KB estimate as the fallback inside `cost()`. Live `uai/fit.py` `need_gb` calls `kv.gb_for` only when `kv.is_known` is true (a cached GGUF header). With no cache, the fit rule uses file size + 1.5 GB and the memory-left table, and it does not add the estimate. `data/models.json` has no KV costs, and this demo does not read GGUF headers.

The bars, verdicts, and “chosen (estimated)” context use the estimate so the four context steps are visible, and every one of those numbers is labeled estimated. The context card also prints the live offline result (`left` and the 8K/16K/32K/64K table). On the RTX 3060 preset, Qwen3.5-9B-heretic-v2 Q4_K_M is **16K** by the estimate and **32K** by the offline rule. Neither number is a measured KV size, and neither is the README’s online `uai pick` (that one read real GGUF headers).

## Snapshot

`src/data/models-snapshot.json` — 33 computer models copied from `data/models.json` at the commit above, extracted 2026-12-12. Groups include Qwen3.5-4B, Qwen3.5-9B (heretic-v2 and the original), Apriel-1.6-15b-Thinker, gemma-4-12B-it, gemma-4-26B-A4B-it, Qwen3.5-27B, gemma-4-31B-it, Inkling-2-Mini, Qwen4-35B-A3B, and Llama-3.3-70B-Instruct, with originals where the list has them. Split GGUF files keep `fileCount` and are flagged: Ollama cannot download split files. The source `untested` text included download and like counts; those counts are not in the snapshot. A model with no UGI and no NatInt is marked **not scored yet**.

Checked examples from that commit (Q4_K_M GB, UGI / NatInt): Qwen3.5-9B-heretic-v2 5.6, 40.53 / 24.2, paired with Qwen3.5-9B 5.7, 15.08 / 30.98. Apriel-1.6-15b-Thinker-Magic_alpha-decensored_MPOA Q3_K_M 7.1 and Q2_K 5.6, 41.3 / 24.55. gemma-4-31B-it-heretic 18.7, 65.69 / 36.53. Qwen3.5-27B-heretic Q2_K 10.1.

Percentiles are inside this subset. They are not uai’s percentiles over the full model list.

## The README speed quote

uai’s README has one measured speed, on an RTX 3060 12 GB, Windows 11, Ollama 0.40.21. The introduction says Qwen3.5-9B-heretic-v2 Q4_K_M ran at 38.5 to 41 tokens/s **with a 32K context** and answered 20 of 20. A later paragraph, same card and “about 1.4 to 1.9 GB” used by the desktop, says the same model runs at 38.5 to 41 tokens/s **with a 64K context**. This page quotes that range and hardware and does not pick one context. It also says Qwen3.5-27B-heretic Q2_K (10.1 GB) ran 7 to 10% on the CPU at 2.4 to 5.9 tokens/s. Mac, Linux, and phones are not measured there. Nothing on this page is that measurement. The MOCK token rate is example data.

## What was not reconfirmed

- Real per-model KV bytes per token. They are not in `data/models.json`. GGUF headers were not fetched.
- Any tokens/second on this machine, on the presets, or on Dean’s computer. His GPU is unknown; VRAM stays editable.
- Which of the README’s 32K and 64K sentences matches the run that produced 38.5 to 41 tokens/s. Both sentences are in the file.
