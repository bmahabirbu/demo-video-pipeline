// The application under the camera: Podman Desktop, built in a checkout.
//
// This is the one file that knows the application. It starts Electron on the checkout the way
// macaron's podman-desktop environment does, with a fresh profile, and hands steps only
// `ctx.page`: an agent works with selectors, not page objects.

import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { _electron as electron, type ElectronApplication, expect, type Page, test } from '@playwright/test';

import type { DemoApp, LaunchOptions } from './src/define.ts';

/** No page objects: steps use ctx.page with the selectors the agent already found. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface DemoPages {}

/**
 * The Podman Desktop checkout, already built (`pnpm build`): EVIDENCE_APP_DIR, or macaron's
 * checkout, or a `podman-desktop` folder next to this repository.
 */
function checkout(): string {
  const beside = join(dirname(fileURLToPath(import.meta.url)), '..', 'podman-desktop');
  const dir = process.env.EVIDENCE_APP_DIR ?? process.env.MACARON_WORK ?? beside;
  if (!existsSync(join(dir, 'package.json'))) {
    throw new Error(
      `No Podman Desktop checkout at ${dir}. Clone and build it there, or set EVIDENCE_APP_DIR to a built checkout.`,
    );
  }
  return dir;
}

/** The settings macaron's environment starts Podman Desktop with: no DevTools window, no telemetry prompt. */
const SETTINGS = {
  'preferences.OpenDevTools': 'none',
  'extensions.autoUpdate': false,
  'extensions.autoCheckUpdates': false,
  'telemetry.enabled': false,
  'telemetry.check': true,
};

/** A normal start shows the welcome page within a few seconds; this leaves room for a slow machine. */
const READY_TIMEOUT_MS = 60_000;

/** Start Podman Desktop from the checkout with a fresh profile, so two recordings of the same steps start the same. */
async function start(options: LaunchOptions): Promise<ElectronApplication> {
  const work = checkout();
  const home = await mkdtemp(join(tmpdir(), 'evidence-home-'));
  // The walkthrough's profile folder, if it has one: what must be there already, such as an
  // extension's storage. Its configuration/settings.json adds to SETTINGS.
  if (options.profile) {
    await cp(options.profile, home, { recursive: true, verbatimSymlinks: true });
  }
  const settingsFile = join(home, 'configuration', 'settings.json');
  const seeded = existsSync(settingsFile) ? (JSON.parse(await readFile(settingsFile, 'utf-8')) as object) : {};
  await mkdir(join(home, 'configuration'), { recursive: true });
  await writeFile(settingsFile, JSON.stringify({ ...SETTINGS, ...seeded }, undefined, 2));
  // The electron package exports the path of its binary.
  const executablePath = createRequire(join(work, 'package.json'))('electron') as string;
  return electron.launch({
    executablePath,
    args: [
      work,
      // Its own Electron data folder: Podman Desktop allows one instance per data folder, and
      // another one (the one the agent drives, or a person's own) may be running.
      `--user-data-dir=${join(home, 'electron-data')}`,
      // Linux runners restrict unprivileged user namespaces: no Chromium sandbox there.
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      ...options.extraArgs,
    ],
    env: { ...process.env, PODMAN_DESKTOP_HOME_DIR: home } as Record<string, string>,
    recordVideo: options.recordVideo,
  });
}

/** Whether the window got as far as the welcome page or the main navigation. */
async function isReady(electronApp: ElectronApplication, timeout: number): Promise<boolean> {
  try {
    const page = await electronApp.firstWindow({ timeout });
    const skip = page.getByRole('button', { name: 'Skip' });
    const navigation = page.getByRole('navigation', { name: 'AppNavigation' });
    await skip.or(navigation).first().waitFor({ state: 'visible', timeout });
    return true;
  } catch {
    return false;
  }
}

/** What a window that is not ready shows, as text, for whoever reads the log. */
async function describeWindow(electronApp: ElectronApplication): Promise<string> {
  try {
    const [page] = electronApp.windows();
    if (!page) {
      return '(no window)';
    }
    const snapshot = await page.locator('body').ariaSnapshot({ timeout: 5_000 });
    return snapshot.trim() ? snapshot.slice(0, 2_000) : '(an empty page)';
  } catch (error: unknown) {
    return `(could not read the window: ${String(error).split('\n')[0]})`;
  }
}

/**
 * Podman Desktop stops its extensions before it quits, and keeps its window on macOS: a plain
 * close() can wait forever. Ask it to exit at once, as its own tests end up doing, and force it
 * if it has not gone after a few seconds.
 */
async function stop(electronApp: ElectronApplication): Promise<void> {
  const child = electronApp.process();
  const gone = new Promise<void>(resolve => {
    if (child.exitCode !== null) {
      resolve();
    } else {
      child.once('exit', () => resolve());
    }
  });
  electronApp.evaluate(({ app: electron }) => electron.exit(0)).catch(() => undefined);
  const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
  await gone;
  clearTimeout(timer);
}

export const app: DemoApp<DemoPages> = {
  test,
  expect,
  async productName(): Promise<string> {
    try {
      const product = JSON.parse(await readFile(join(checkout(), 'product.json'), 'utf-8')) as { name?: string };
      return product.name ?? 'Podman Desktop';
    } catch {
      return 'Podman Desktop';
    }
  },
  async launch(options): Promise<ElectronApplication> {
    // Now and then (seen on the first start after the machine sat idle) the window loads but the
    // application never finishes starting. Waiting does not help and a second start does: so a
    // start that is not ready in time is stopped, reported, and tried once more.
    const first = await start(options);
    if (await isReady(first, READY_TIMEOUT_MS)) {
      return first;
    }
    console.log(`Podman Desktop was not ready after ${READY_TIMEOUT_MS / 1000}s. Its window showed:`);
    console.log(await describeWindow(first));
    console.log('Starting it once more.');
    await stop(first);
    return start(options);
  },
  async firstPage(electronApp): Promise<Page> {
    const page = await electronApp.firstWindow();
    // A fresh profile opens on the welcome page: dismiss it, as the mcp-testing skill does.
    const skip = page.getByRole('button', { name: 'Skip' });
    const navigation = page.getByRole('navigation', { name: 'AppNavigation' });
    await expect(skip.or(navigation).first()).toBeVisible({ timeout: 120_000 });
    if (await skip.isVisible()) {
      await skip.click();
    }
    await expect(navigation).toBeVisible({ timeout: 30_000 });
    return page;
  },
  close: stop,
  pages: () => ({}),
};
