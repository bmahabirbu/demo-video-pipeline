/**********************************************************************
 * Copyright (C) 2026 Red Hat, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * SPDX-License-Identifier: Apache-2.0
 ***********************************************************************/

// The recorder. One Playwright test per demo: launch the application with a fresh profile, run
// the demo's steps with a visible cursor, and write raw.webm plus record.json. It needs
// Playwright and nothing else: the studio does everything after this.
// Run through `node src/cli.ts record [name]`, which sets DEMOS and the virtual screen.
//
// A recording that passes replaces out/<name>/. One that fails goes to out/<name>/failed/ and
// leaves the last good recording and its video alone. A rehearsal (DEMO_REHEARSE=1) runs the
// same steps as fast as they go, without video, and reports in out/<name>/rehearsal/.

import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import type { ElectronApplication, Locator, Page } from '@playwright/test';

import { app } from '../app.ts';
import {
  DEMOS_DIR,
  OUT_ROOT,
  outDir,
  type Point,
  type RecordedStep,
  type RecordFile,
  run,
  VIDEO,
  WINDOW,
  writeJson,
} from '../studio/src/project.ts';
import { type DemoCursor, installFakeCursor } from './cursor.ts';
import type { DemoContext, DemoDefinition } from './define.ts';
import { ATTEMPT_FOLDERS, listDemoNames, loadDemoActions } from './demo.ts';
import { hideSyncMarker, showSyncMarker, SYNC_MARKER_MS } from './markers.ts';

const { test, expect } = app;

const SHOW_SETTLE_MS = 800;
/** The cursor rests on its target this long before clicking, so viewers see what is clicked. */
const REST_BEFORE_CLICK_MS = 200;
const WINDOW_APPEAR_TIMEOUT_MS = 60_000;
const WEBVIEW_TIMEOUT_MS = 30_000;
/** How long ctx.webview() insists on finding the webview's page by its address. */
const WEBVIEW_BY_ADDRESS_MS = 5_000;

const rehearsal = process.env.DEMO_REHEARSE === '1';
const selected = process.env.DEMOS ? process.env.DEMOS.split(',').filter(Boolean) : await listDemoNames();

test.describe.configure({ mode: 'serial' });

for (const name of selected) {
  test(name, async () => {
    await recordDemo(name);
  });
}

/** Fail in a second, with what to do about it, when the machine lacks something the demo needs. */
async function checkRequirements(demo: DemoDefinition): Promise<void> {
  const missing: string[] = [];
  for (const requirement of demo.requires ?? []) {
    const result = await run('sh', ['-c', requirement.check], { allowFailure: true });
    if (result.code !== 0) {
      missing.push(requirement.hint);
    }
  }
  if (missing.length > 0) {
    throw new Error(`This machine is not ready for ${demo.name}: ${missing.join('; ')}`);
  }
}

async function runSetup(demo: DemoDefinition): Promise<void> {
  for (const command of demo.setup ?? []) {
    console.log(`[${demo.name}] setup: ${command}`);
    await run('sh', ['-c', command], { inherit: true });
  }
}

/** Size the window as soon as it exists, so even the startup frames fill the 16:9 video. */
async function sizeWindowWhenItAppears(electronApp: ElectronApplication): Promise<void> {
  const deadline = Date.now() + WINDOW_APPEAR_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const sized = await electronApp.evaluate(({ BrowserWindow }, size) => {
      const window = BrowserWindow.getAllWindows().find(candidate => !candidate.isDestroyed());
      if (!window) {
        return false;
      }
      window.setContentSize(size.width, size.height);
      window.center();
      return true;
    }, WINDOW);
    if (sized) {
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`No window appeared within ${WINDOW_APPEAR_TIMEOUT_MS}ms`);
}

/** The current step's cue: set by ctx.cue(), or by the step's first click. Times are clock milliseconds. */
interface CueState {
  at?: number;
  /** When the click that set the cue was sent. */
  click?: number;
  cursor?: Point;
}

/** Where the visible cursor is, in CSS pixels. */
interface Pointer {
  x: number;
  y: number;
}

function toPoint(pointer: Pointer): Point {
  return {
    x: Math.round((pointer.x / WINDOW.width) * 1000) / 1000,
    y: Math.round((pointer.y / WINDOW.height) * 1000) / 1000,
  };
}

/** Draw the window's cursor or its ripple directly: mouse events over a webview never reach the window's document. */
async function drawCursor(page: Page, what: keyof DemoCursor, x: number, y: number): Promise<void> {
  await page.evaluate(
    ([what, x, y]) => (window as unknown as { __demoCursor?: DemoCursor }).__demoCursor?.[what](x, y),
    [what, x, y] as const,
  );
}

/** An address without its #fragment: an extension's page changes it as it navigates. */
function withoutFragment(url: string): string {
  return url.split('#')[0];
}

/** The <webview> elements on screen (extension pages): each one's address and its corner in the window. */
async function shownWebviews(page: Page): Promise<{ url: string; x: number; y: number }[]> {
  const shown = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement & { getURL?: () => string }>('webview')]
      .map(view => ({ view, rect: view.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 0 && rect.height > 0)
      .map(({ view, rect }) => {
        let url = view.getAttribute('src') ?? '';
        try {
          url = view.getURL?.() ?? url;
        } catch {
          // not attached yet: its src will do
        }
        return { url, x: rect.x, y: rect.y };
      }),
  );
  return shown.map(view => ({ ...view, url: withoutFragment(view.url) }));
}

/**
 * Where the page of `target` starts in the window: nothing for the window itself, else the corner
 * of the <webview> showing it (an extension's page), so the cursor glides to the right spot.
 */
async function pageOrigin(page: Page, target: Locator): Promise<Pointer | undefined> {
  if (target.page() === page) {
    return undefined;
  }
  const shown = await shownWebviews(page);
  const url = withoutFragment(target.page().url());
  // By address; a lone webview is taken as the one, should its address differ.
  const view = shown.find(candidate => candidate.url === url) ?? (shown.length === 1 ? shown[0] : undefined);
  if (!view) {
    throw new Error(`${target} is in a page the window does not show: open the extension's page first`);
  }
  return { x: view.x, y: view.y };
}

function createContext(page: Page, electronApp: ElectronApplication, cue: CueState, pointer: Pointer): DemoContext {
  const glideTo = async (x: number, y: number): Promise<void> => {
    if (rehearsal) {
      await page.mouse.move(x, y);
    } else {
      const distance = Math.hypot(x - pointer.x, y - pointer.y);
      const frames = Math.round(Math.min(36, Math.max(10, distance / 22)));
      const from = { ...pointer };
      for (let i = 1; i <= frames; i++) {
        const t = i / frames;
        const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        const at = { x: from.x + (x - from.x) * eased, y: from.y + (y - from.y) * eased };
        await page.mouse.move(at.x, at.y);
        await drawCursor(page, 'move', at.x, at.y);
        await page.waitForTimeout(12);
      }
    }
    pointer.x = x;
    pointer.y = y;
  };

  /** Glide to the target; true when it is in a webview. */
  const glideToLocator = async (target: Locator): Promise<boolean> => {
    await expect(target).toBeVisible();
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) {
      throw new Error(`No bounding box for ${target}`);
    }
    const origin = await pageOrigin(page, target);
    await glideTo((origin?.x ?? 0) + box.x + box.width / 2, (origin?.y ?? 0) + box.y + box.height / 2);
    return origin !== undefined;
  };

  const click = async (target: Locator): Promise<void> => {
    const inWebview = await glideToLocator(target);
    // The cue is when the cursor arrives: always before the click, whatever the click changes.
    const setsCue = cue.at === undefined;
    if (setsCue) {
      cue.at = Date.now();
      cue.cursor = toPoint(pointer);
    }
    if (!rehearsal) {
      await page.waitForTimeout(REST_BEFORE_CLICK_MS);
      if (inWebview) {
        await drawCursor(page, 'ripple', pointer.x, pointer.y);
      }
    }
    if (setsCue) {
      cue.click = Date.now();
    }
    await target.click();
  };

  return {
    ...app.pages(page),
    page,
    electronApp,
    expect,
    click,
    hover: async (target): Promise<void> => {
      // over a webview, the window's mouse moves reach the webview's page: it shows its hover styles
      await glideToLocator(target);
    },
    glideTo,
    webview: async (): Promise<Page> => {
      // An extension's webview is a page of its own. Take the one whose address is that of the
      // <webview> on screen; should no address match for a while, the newest page that answers.
      const started = Date.now();
      while (Date.now() - started < WEBVIEW_TIMEOUT_MS) {
        const shown = await shownWebviews(page);
        const others = electronApp
          .windows()
          .filter(window => window !== page)
          .reverse();
        const matching = others.filter(other => shown.some(view => view.url === withoutFragment(other.url())));
        const byAge = shown.length > 0 && Date.now() - started > WEBVIEW_BY_ADDRESS_MS ? others : [];
        for (const candidate of matching.length > 0 ? matching : byAge) {
          try {
            await candidate.evaluate(() => true);
            return candidate;
          } catch {
            // closed or stale: try the next one
          }
        }
        await page.waitForTimeout(250);
      }
      throw new Error(
        `No extension page is shown after ${WEBVIEW_TIMEOUT_MS / 1000}s: open it from the navigation before ctx.webview()`,
      );
    },
    type: async (target, text): Promise<void> => {
      await click(target);
      await target.fill('');
      if (rehearsal) {
        await target.fill(text);
      } else {
        await target.pressSequentially(text, { delay: 45 });
      }
    },
    pause: async (ms): Promise<void> => {
      if (!rehearsal) {
        await page.waitForTimeout(ms);
      }
    },
    mockOpenDialog: async (filePaths): Promise<void> => {
      await electronApp.evaluate(({ dialog }, paths) => {
        dialog.showOpenDialog = (() =>
          Promise.resolve({ canceled: false, filePaths: paths })) as typeof dialog.showOpenDialog;
      }, filePaths);
    },
    cue: (): void => {
      cue.at = Date.now();
      cue.click = undefined;
      cue.cursor = toPoint(pointer);
    },
  };
}

/**
 * A picture of the window. With a webview on screen, pass the application: Playwright's screenshot
 * lays the webview's content out wider than it is, cut off on the right, so Electron takes it.
 */
async function saveWindowPicture(page: Page, file: string, electronApp?: ElectronApplication): Promise<void> {
  if (electronApp) {
    try {
      const browserWindow = await electronApp.browserWindow(page);
      const png = await browserWindow.evaluate(async window => (await window.capturePage()).toPNG().toString('base64'));
      await writeFile(file, Buffer.from(png, 'base64'));
      return;
    } catch {
      // fall back to Playwright's screenshot
    }
  }
  await page.screenshot({ path: file });
}

/** What the page shows when a step fails: a picture, and its accessibility tree as text, which is cheaper to read. */
async function saveFailure(page: Page, dir: string, demo: string, electronApp?: ElectronApplication): Promise<void> {
  // An extension's webview is a page of its own, not in the window's snapshot.
  const webviews = electronApp?.windows().filter(window => window !== page) ?? [];
  for (const [index, webview] of webviews.entries()) {
    try {
      const file = webviews.length === 1 ? 'failure.webview.aria.yml' : `failure.webview-${index + 1}.aria.yml`;
      await writeFile(join(dir, file), await webview.locator('body').ariaSnapshot({ timeout: 5_000 }));
    } catch {
      // closed or stale webview: nothing to save
    }
  }
  try {
    await saveWindowPicture(page, join(dir, 'failure.png'), webviews.length > 0 ? electronApp : undefined);
  } catch (error: unknown) {
    console.error(`[${demo}] could not save failure.png:`, error);
  }
  try {
    await writeFile(join(dir, 'failure.aria.yml'), await page.locator('body').ariaSnapshot());
  } catch (error: unknown) {
    console.error(`[${demo}] could not save failure.aria.yml:`, error);
  }
}

async function recordDemo(name: string): Promise<void> {
  // Everything is written to a scratch folder first: the demo's own folder changes only at the end.
  const attempt = join(OUT_ROOT, '.recording', name);
  const videoDir = join(attempt, '.video');
  await rm(attempt, { recursive: true, force: true });
  await mkdir(videoDir, { recursive: true });

  const steps: RecordedStep[] = [];
  const markers: number[] = [];
  let readyAt = 0;
  let appVersion = 'unknown';
  let electronApp: ElectronApplication | undefined;
  let page: Page | undefined;
  let demo: DemoDefinition | undefined;
  let failure: Error | undefined;

  const flashMarker = async (target: Page): Promise<void> => {
    if (rehearsal) {
      return;
    }
    markers.push(await target.evaluate(showSyncMarker));
    await target.waitForTimeout(SYNC_MARKER_MS);
    await target.evaluate(hideSyncMarker);
  };

  try {
    demo = await loadDemoActions(name);
    const profile = demo.profile ? resolve(DEMOS_DIR, demo.profile) : undefined;
    if (profile && !existsSync(profile)) {
      throw new Error(`${name}.steps.ts names the profile folder "${demo.profile}", and ${profile} does not exist`);
    }
    await checkRequirements(demo);
    await runSetup(demo);

    // Linux has no Retina screen: render at 1.5x so the 1280x720 window fills a 1080p frame sharply.
    const scale = process.env.DEMO_SCALE_FACTOR ?? (process.platform === 'linux' ? '1.5' : undefined);
    electronApp = await app.launch({
      recordVideo: rehearsal ? undefined : { dir: videoDir, size: { width: VIDEO.width, height: VIDEO.height } },
      extraArgs: scale ? [`--force-device-scale-factor=${scale}`] : [],
      profile,
    });
    await sizeWindowWhenItAppears(electronApp);
    page = await app.firstPage(electronApp);
    appVersion = await electronApp.evaluate(({ app: electron }) => electron.getVersion());
    // On the window only: an extension's webview is a page too, and the window's cursor is drawn over it.
    await page.addInitScript(installFakeCursor);
    await page.evaluate(installFakeCursor);
    const pointer: Pointer = { x: WINDOW.width / 2, y: WINDOW.height / 2 };
    await page.mouse.move(pointer.x, pointer.y);
    await flashMarker(page);
    // Start-up runs from the first frame until here; the studio turns it into a wait step.
    readyAt = Date.now();

    const cue: CueState = {};
    const ctx = createContext(page, electronApp, cue, pointer);
    for (const step of demo.steps) {
      const start = Date.now();
      cue.at = undefined;
      cue.click = undefined;
      cue.cursor = undefined;
      try {
        await step.action(ctx);
        if (step.type === 'show' && !rehearsal) {
          await page.waitForTimeout(SHOW_SETTLE_MS);
        }
      } catch (error: unknown) {
        await saveFailure(page, attempt, name, electronApp);
        throw new Error(`Step "${step.id}" failed: ${error instanceof Error ? error.message : String(error)}`, {
          cause: error,
        });
      }
      steps.push({
        id: step.id,
        type: step.type,
        start,
        end: Date.now(),
        cue: cue.at,
        click: cue.click,
        cursorAtCue: cue.cursor,
        cursorAtEnd: toPoint(pointer),
      });
    }
    await flashMarker(page);
  } catch (error: unknown) {
    failure = error instanceof Error ? error : new Error(String(error));
  } finally {
    // Cleanup runs even when a step failed. After the last marker nothing reaches the video:
    // the plan ends at the last step.
    if (demo?.cleanup && electronApp && page && !page.isClosed()) {
      try {
        await demo.cleanup(createContext(page, electronApp, {}, { x: 0, y: 0 }));
      } catch (error: unknown) {
        console.error(`[${name}] cleanup failed:`, error);
        failure ??= new Error(`Cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (electronApp) {
      try {
        await app.close(electronApp);
      } catch (error: unknown) {
        console.error(`[${name}] error closing the app:`, error);
      }
    }
  }

  const video = rehearsal ? undefined : page?.video();
  if (video) {
    await video.saveAs(join(attempt, 'raw.webm'));
  }
  await rm(videoDir, { recursive: true, force: true });

  const record: RecordFile = {
    demo: name,
    product: await app.productName(),
    appVersion,
    video: 'raw.webm',
    recordedAt: new Date().toISOString(),
    passed: !failure,
    // Playwright colours its messages for a terminal; the file is read by people and tools.
    error: failure ? stripVTControlCharacters(failure.message) : undefined,
    rehearsal: rehearsal || undefined,
    readyAt,
    markers,
    steps,
  };
  await writeJson(join(attempt, 'record.json'), record);

  // A recording that passed becomes the demo's folder. Anything else is kept beside the last good one.
  const dir = outDir(name);
  if (!rehearsal && !failure) {
    await rm(dir, { recursive: true, force: true });
    await rename(attempt, dir);
  } else {
    const kept = join(dir, rehearsal ? ATTEMPT_FOLDERS.rehearsal : ATTEMPT_FOLDERS.failed);
    await rm(kept, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    await rename(attempt, kept);
  }

  if (failure) {
    throw failure;
  }
}
