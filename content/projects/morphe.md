---
order: 2
title: morphe
description: >-
  Morphic coding harness: one loop and one bash tool, reshaped by the model for
  each project.
---
**morphe**: a morphic coding harness. It starts with a simple loop, one `bash` tool and a 300-word system prompt, and in each project the model can rewrite its own harness (the loop, the tools, the prompt) to fit what that project needs.

**Stack:** TypeScript · Node 22 · Anthropic, OpenAI, DeepSeek, OpenRouter or any Chat Completions model

![morphe](wordmark.svg)

## Why morphic

Coding harnesses try to be good at every task in every repository, so they ship many tools, long prompts and fixed workflows. Most of that is complexity a given project never needs. morphe cuts it and lets the model decide what this project needs: `/morph` has it study how the project builds, tests and deploys, then grow the cheapest harness that covers it. When the project changes, morph again.

## Key Features

- **Every file is an extension point**: a file in `.morphe/` named like one of morphe's (`tools.ts`, `prompt.ts`, `loop.ts`, `context.ts`...) overrides it, or imports the original and changes one piece
- **Small**: about 1,500 lines of TypeScript and no build step, so the model can read its own source to reshape it
- **Shared like code**: commit `AGENTS.md`, `.agents/` and `.morphe/`, and the whole team gets the same harness, reviewed like any other change
- **Any model**: Anthropic, OpenAI, DeepSeek, OpenRouter, or local models through Ollama or vLLM
- **Headless too**: `morphe -p "fix the failing test"` runs one task and prints the reply

## Getting Started

```bash
npm install -g github:rogarmu8/morphe
cd your/project
mo          # mo is morphe, shorter
> /morph    # the model shapes morphe to this project
```

[View on GitHub](https://github.com/rogarmu8/morphe)
