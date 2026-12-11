# Pi-Memo

### Local-First Autonomous Coding Agent Harness

![TypeScript](https://img.shields.io/badge/TypeScript-ESM-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)

## Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [How It Works](#how-it-works)
- [Evaluation & Verification](#evaluation--verification)
- [Development](#development)

---

## Overview

Pi-Memo is a local-first coding agent harness that fixes bugs, runs tests, and learns from past mistakes directly inside your repositories. Instead of relying on a single fragile LLM loop, it combines five core layers:

- **Safe Execution Loop:** Gives the agent file and terminal tools while stopping repetitive loops before they burn tokens.
- **Smart Context Compaction:** Automatically trims stale file reads and long terminal logs so the agent stays sharp over long debugging sessions.
- **Automated Verification:** Runs your project's test suite before the agent is allowed to finish, feeding failures back for self-correction.
- **Closed-Loop Local Memory:** Remembers recurring errors and how they were fixed, turning them into plain-Markdown rules you can commit to Git.
- **Isolated Sandboxes:** Runs code safely either in a path-jailed local workspace or inside an offline Docker container.

---

## Key Features

### Smart Context Management
- **Noise Reduction:** Clears out outdated file reads and giant terminal logs once they are no longer needed, keeping only recent turns and key error lines.
- **Structured Handoffs:** When a session grows too large, compresses older history into a clean structured summary of modified files, tested commands, and ruled-out ideas.
- **Prompt-Cache Friendly:** Only compacts when context genuinely fills up, avoiding unnecessary re-processing costs on cloud models.

### Built-in Safety & Verification
- **Loop Prevention:** Allows the agent to read through large files in chunks, while blocking redundant re-reads and repeated failing commands.
- **Exit Verification:** Automatically detects or runs your test command (`pytest`, `npm test`, `cargo test`, etc.) and asks the agent to fix remaining failures before exiting.
- **Premature-Stop Recovery:** Catches cases where smaller local models stop mid-task after a failed command and nudges them to finish.

### Self-Improving Local Memory
- **100% Local & Auditable:** All session logs, error histories, and learned rules live inside `.pi-memo/` in your repository—no external vector database or cloud memory required.
- **Pattern Distillation:** Groups recurring errors across past runs and distills them into concise, reusable rules in `.pi-memo/rules.md`.
- **Bring Your Own Model (BYOK):** Works out of the box with Google Gemini, OpenAI, Anthropic, Groq, OpenRouter, or completely free local models via Ollama.

---

## Architecture

![Pi-Memo Architecture](docs/architecture.png)

> Want the deep dive? See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for sequence diagrams, module-by-module code pointers, and design tradeoffs.

---

## Tech Stack

### Core Runtime
- **TypeScript (ESM)** & **Node.js (>= 20)**
- **Zod** for strict runtime validation of distilled rules and compaction summaries

### LLM Providers
- **Cloud:** Google Gemini, OpenAI, Anthropic, Groq, OpenRouter (BYOK)
- **Local:** Ollama (zero API key required, tested with `qwen3.5:9b`)

### Isolation & Tooling
- **Local Sandbox:** Path-jailed filesystem access + shell safety filters
- **Docker Sandbox:** Ephemeral `--network none` containers mounted to `/workspace`
- **Built-in Tools:** `read`, `write`, `edit`, and `bash`

---

## Project Structure

```text
Pi_memo/
├── src/
│   ├── cli.ts              # CLI entrypoint (run, distill, memory, history)
│   ├── core/               # Agent loop, harness factory, LLM boundary, event stream
│   ├── compaction/         # Two-stage context pruning & structured handoff
│   ├── guards/             # Loop detector & test verification gate
│   ├── memory/             # Episode logging, pattern distillation, rule retrieval
│   ├── providers/          # Unified adapters for Gemini, Ollama, OpenAI, Anthropic
│   ├── sandbox/            # Local and Docker execution sandboxes
│   └── tools/              # File and shell tools exposed to the agent
├── adapters/
│   └── harbor/             # Harbor benchmark agent integration (pi_memo_agent.py)
├── eval/                   # Ablation benchmark runner, unit tests, and fixtures
└── docs/                   # Architecture diagram and deep-dive guide
```

---

## Prerequisites

- **Node.js** `>= 20`
- **npm**
- **Docker** *(optional — only needed for `--sandbox docker`)*
- **Ollama** *(optional — for running local models without an API key)*

---

## Installation

### 1. Clone the repository

```bash
git clone [https://github.com/](https://github.com/)<your-username>/Pi_memo.git
cd Pi_memo
```

### 2. Install dependencies & build

```bash
npm install
npm run build
npm link
```

*(If `npm link` gives a permissions error on macOS, run `node dist/cli.js` directly instead of `pi-memo`.)*

---

## Configuration

### Environment Variables

Create a `.env` file in your working directory (or export variables in your shell) for whichever provider you choose:

```env
# Cloud providers (pick one)
GEMINI_API_KEY=your_google_ai_studio_key
OPENAI_API_KEY=your_openai_key
ANTHROPIC_API_KEY=your_anthropic_key

# Optional: override default rate limit (requests per minute)
GEMINI_RPM=13
```

No API key is needed if you use `--provider ollama`:

```bash
ollama serve
ollama pull qwen3.5:9b
```

---

## Usage

### Run the agent on a repository

```bash
# Cloud model (Google Gemini) in local sandbox
pi-memo run \
  --dir /path/to/repo \
  --provider google \
  --model gemini-flash-latest \
  --prompt "Fix the failing unit test and verify all tests pass"

# Local model (Ollama) inside an isolated Docker container
pi-memo run \
  --dir /path/to/repo \
  --provider ollama \
  --model qwen3.5:9b \
  --sandbox docker \
  --max-turns 25 \
  --verify-cmd "pytest -q" \
  --prompt "Fix the regression in schema validation"
```

### Distill & inspect local memory

```bash
# Promote recurring error -> recovery patterns into .pi-memo/rules.md
pi-memo distill --dir /path/to/repo --provider ollama --model qwen3.5:9b

# View learned rules and episode count for a repository
pi-memo memory --dir /path/to/repo

# View past session runs and token stats
pi-memo history --dir /path/to/repo
```

> **Tip for Git:** Inside any target repo, commit `.pi-memo/rules.md` to share learned rules with your team, and add `.pi-memo/sessions/` and `.pi-memo/episodes.jsonl` to `.gitignore`.

---

## How It Works

1. **Setup:** You point `pi-memo` at a repository and describe the task. The harness detects the project stack (Node, TypeScript, Python, or Rust) and spins up the chosen sandbox.
2. **Memory Retrieval:** Before calling the model, Pi-Memo checks `.pi-memo/rules.md` and injects any relevant project rules into context.
3. **Think & Act:** The agent reads files, edits code, and runs terminal commands inside the sandbox while streaming live turn-by-turn progress to your terminal.
4. **Guard & Compact:** If the agent repeats itself or gets stuck re-reading the same lines, the loop guard steps in. If the conversation gets long, the compactor trims old noise automatically.
5. **Verify:** When the agent says it is done, the verification gate runs your test suite. If tests fail, the error output is handed back to the agent to fix.
6. **Learn:** Every run saves a trace in `.pi-memo/sessions/` and logs error recoveries in `.pi-memo/episodes.jsonl`. Running `pi-memo distill` turns recurring recoveries into permanent rules for future sessions.

---

## Evaluation & Verification

### Real-World Repositories

| Repository / Task | Model | Result | Highlights |
| --- | --- | --- | --- |
| `vercel/ms` (scientific notation feature + tests) | Ollama (`qwen3.5:9b`) | **Passed** | Solved in **8 turns**, 0 loop blocks |
| `marshmallow-1343` (`@validates` `None` regression) | Gemini (`3.5-flash-lite`) | **Passed** | Clean checkout, **780/780** `pytest` passing, 0 loop blocks |

### Local Ablation Suite (`gemini-3.5-flash-lite`)

| Mode | Pass@1 | Avg Turns | Avg Input Tokens | Rules Applied |
| --- | ---: | ---: | ---: | ---: |
| Baseline | 100.0% | 8.88 | 6,059 | 0 |
| Guards + Compaction | 87.5% | 8.88 | 6,366 | 0 |
| Pi-Memo Full | 87.5% | 9.00 | 6,421 | 11 |
| Pi-Memo Cross-Stack Transfer | 100.0% | 9.25 | 7,269 | 12 |

---

## References

Pi-Memo's architecture and evaluation protocols draw directly from two recent research papers:

1. **Experience Distillation & Harness Memory (`MemoHarness`)**:  
   Huang, Y., Wang, W., et al. (2026). *MemoHarness: Agent Harnesses That Learn from Experience*. arXiv:2607.14159. https://arxiv.org/abs/2607.14159
2. **Working-Context Compaction (`CompAct-Bench`)**:  
   Chen, J., et al. (2026). *CompAct-Bench: A Benchmark for Working-Context Compaction in Long-Horizon Agent Tasks*. arXiv:2611.25673. https://arxiv.org/abs/2611.25673
