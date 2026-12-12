# local-llm-fit

## Goal

A local, single-user visual explainer of the hardware-aware model picker in all-uncensored-ai (`uai`, https://github.com/51bodila/all-uncensored-ai, MIT): enter or detect a machine's VRAM, RAM and free disk, and watch uai's fit rule decide which local models fit, which quant it would take, and which context (8K, 16K, 32K or 64K) it would give them. The visual payoff is a stacked memory bar per model and quant (weights + compute buffers + KV cache + headroom, drawn against the memory budget) plus a ranked table with uncensored builds next to the makers' originals, colored fits / tight / won't fit. This is an independent reimplementation of uai's published sizing logic for explanation; it does not install anything and never runs uai.

## Verify first

Re-read uai's source at build time (read-only). If the live source differs from the notes below, follow the live source and note the difference in this app's README. Do not vendor uai code, and never download, execute or vendor `install.sh`, `install.ps1`, or any uai installer or script.

Facts checked on 2026-12-12 from uai at commit `0d7c7959d86e98bacabc4623c743ae481bc9a73b` (committed 2026-12-11 01:26 +02:00). That commit was still HEAD when this app was built. Files: `README.md`, `uai/detect.py`, `uai/fit.py`, `uai/kv.py`, `uai/models.py`, `uai/modelfile.py`, `uai/ollama.py`, `data/models.json`, `data/models-status.json`. `data/models.sample.json` is fictitious and was not used.

Live difference, followed in the UI and noted in the README: `uai/fit.py` `need_gb` adds KV bytes only when `kv.is_known` (a cached GGUF header). The 16 KB/token/B estimate in `uai/kv.py` `estimate` is not applied on a cache miss; the offline rule is file size + 1.5 GB and the memory-left context table. This demo still draws the estimate, labels it estimated, and also shows the offline rule.

## Single-user MVP

Hardware panel with the RTX 3060 12 GB and Dean's rig presets (both simulated), detect, and a budget readout. Stacked memory bar across 8K / 16K / 32K / 64K. Context picker. Ranked table with pairs and fits / tight / won't fit. Ollama panel that is LIVE only when localhost:11434 answers, otherwise a labeled MOCK stream. Fit engine in pure TypeScript. Checked-in snapshot of about 30 computer models from uai's `data/models.json`.

Out: installing Ollama or models, creating `my-ai`, running or vendoring uai or its installers, downloading GGUF files, the refusal test and its questions, phone models, presenting estimated KV or mock tok/s as measured.

## Stack

- Bun — runtime, package manager, `bun test`, and the HTTP server that probes hardware and proxies local Ollama
- Vite + React + shadcn/ui (nova preset) — one-screen utility
- SVG/CSS stacked bars
- Ollama HTTP API on 127.0.0.1:11434 — optional live mode; the browser never talks to Ollama directly

## Testing

`bun test` covers budget (GPU reserve, unified 75%, CPU 60%, GPU under 4 GB), need (1.5 GB unknown vs 1.0 + KV at 8K), disk, fits / tight / won't fit including tight only in GPU mode, quant ladder and slow fallback, context boundaries at 1 / 3 / 6 GB, known-KV step search, and ranking (percentile ties, equal composite weights, weak NatInt, unscored last, label order). No git hooks.
