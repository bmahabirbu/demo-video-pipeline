---
name: ai-lab-video
description: >-
  What is particular to Podman AI Lab (containers/podman-desktop-extension-ai-lab) when filming
  it: the folder to load, its navigation entry, settings, models and catalog, the look of its
  forms, and the containers it starts. Use with the podman-desktop-extension-video skill when
  asked for a video of AI Lab or of a pull request in its repository.
---

# Filming Podman AI Lab

Follow `skills/podman-desktop-extension-video/SKILL.md`: loading the extension, working in its
page, the profile, cleaning up. This file only fills in AI Lab's names and values. They were
read from AI Lab 1.10; check them against the checkout when something does not match.

## Names

- Folder to load: `packages/backend` (the frontend is built into it by `pnpm build` at the root).
- Navigation entry: `AI Lab`. Its page has its own navigation: Dashboard, Recipe Catalog,
  Running, Catalog (models), Services, Playgrounds, Local Server.
- Storage folder: `extensions-storage/redhat.ai-lab/`.

## Profile

`configuration/settings.json`:

```json
{
  "ai-lab.models.path": "/Users/<person>/.local/share/containers/podman-desktop/extensions-storage/redhat.ai-lab/models",
  "ai-lab.apiPort": 10435,
  "ai-lab.showGPUPromotion": false
}
```

- `ai-lab.models.path`: a fresh profile has no downloaded models, and the service and playground
  forms list only downloaded ones. The person's own are usually in the folder above: check it exists and has
  models, and use the ones there rather than downloading gigabytes on camera.
- `ai-lab.apiPort`: the default, 10434, is taken by the person's running Podman Desktop, and the
  status bar then shows "AI Lab API listening error".
- `ai-lab.showGPUPromotion`: a banner at the top of every page otherwise.

Catalog entries (models, recipes) the change needs go in
`extensions-storage/redhat.ai-lab/user-catalog.json`:

```json
{ "version": "<version of packages/backend/src/assets/ai.json>", "models": [], "recipes": [], "categories": [] }
```

An entry replaces the built-in one with the same `id`: copy the built-in entry from `ai.json` and
change what you need.

## Its pages

- Selects (model, runtime): open one by clicking its textbox, for example
  `ai.getByRole('textbox', { name: 'Select Model', exact: true })`. Its options are
  `ai.locator('.svelte-select-list .item', { hasText: '<text>' })`.
- A model service: Services, `New Model Service`, `Create service`; it is ready when
  `Open service details` shows. Starting one is a `wait` step.
- A playground: Playgrounds, `New Playground`.
- A recipe's start page: its card's `More details` in the Recipe Catalog, then `Start recipe`.
  The download button on the card clones the recipe instead.

## What it starts

Inference servers are containers with the label `ai-lab-inference-server`, whose value lists the
model ids: `label=ai-lab-inference-server=["<model id>"]` as the filter. The person's own, even
stopped, show in Services: say so in your report.

## Platform

- The OpenVINO provider is registered on x64 only (`packages/backend/src/studio.ts`).
- The llama.cpp image is large: check it is already pulled (`podman images`, the reference is in
  `packages/backend/src/assets/inference-images.json`), or the first service start is a long
  wait.
