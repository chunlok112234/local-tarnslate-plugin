import { chromium, expect, test, type BrowserContext } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startMockServer, type MockServer } from './mock-server';

let context: BrowserContext;
let server: MockServer;
let extensionId: string;
let userDataDir: string;

const extensionPath = resolve('dist');

test.describe.serial('Hy Translate extension', () => {
  test.beforeAll(async () => {
    server = await startMockServer();
    userDataDir = await mkdtemp(join(tmpdir(), 'hy-translate-e2e-'));
    context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--allow-chrome-scheme-url',
      ],
    });

    const internals = await context.newPage();
    await internals.goto('chrome://extensions-internals');
    const extensions = await internals.evaluate(
      () => JSON.parse(document.body.innerText) as Array<{ id: string; name?: string }>,
    );
    const extension = extensions.find((candidate) => candidate.name?.includes('Hy Translate'));
    if (!extension) throw new Error('Hy Translate extension did not load');
    extensionId = extension.id;
    await internals.close();

    const setup = await context.newPage();
    await setup.goto(`chrome-extension://${extensionId}/options.html`);
    await setup.evaluate(
      async (settings) => {
        await chrome.storage.local.set({ hySettings: settings });
      },
      {
        backend: 'server',
        sourceLang: 'en',
        targetLang: 'es',
        autoTranslateSelection: false,
        pageDisplayMode: 'bilingual',
        translateDynamicContent: false,
        maxPageBlocks: 80,
        server: {
          baseUrl: server.url,
          model: 'Hy-MT3-1.8B',
          apiKey: '',
          timeoutMs: 60_000,
        },
      },
    );
    await setup.close();
  });

  test.afterAll(async () => {
    await context?.close();
    await server?.close();
    if (userDataDir) await rm(userDataDir, { recursive: true, force: true });
  });

  test('selection bubble and page translation work against a llama.cpp server', async () => {
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(`${server.url}/page`);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.hyTranslateInstalled))
      .toBe('1');

    await page.evaluate(() => {
      const heading = document.querySelector('h1');
      if (!heading) throw new Error('heading missing');
      const range = document.createRange();
      range.selectNodeContents(heading);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      heading.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    const trigger = page.locator('#hy-translate-root .hy-trigger');
    await expect(trigger).toHaveAttribute('data-visible', 'true');
    await trigger.click();
    await expect(page.locator('#hy-translate-root .hy-bubble')).toBeVisible();
    await expect(page.locator('#hy-translate-root .hy-result')).toContainText(
      '[ES] Hello world',
      { timeout: 60_000 },
    );
    await page.locator('#hy-translate-root .hy-bubble .hy-icon-button').click();

    const control = await context.newPage();
    await control.goto(`chrome-extension://${extensionId}/options.html`);
    await control.evaluate(
      async (targetUrl) => {
        const tabs = await chrome.tabs.query({});
        const tab = tabs.find((candidate) => candidate.url?.startsWith(targetUrl));
        if (!tab?.id) throw new Error('Test tab not found');
        await chrome.tabs.sendMessage(tab.id, { type: 'content:translate-page' });
      },
      server.url,
    );
    await control.close();

    await expect
      .poll(() => page.locator('.hy-translation').count(), { timeout: 60_000 })
      .toBeGreaterThanOrEqual(4);
    await expect(
      page.locator('.hy-translation').filter({ hasText: '[ES] Click here to continue.' }),
    ).toHaveCount(1);

    const showOriginal = page.locator('.hy-page-progress button', {
      hasText: 'Show original',
    });
    await expect(showOriginal).toBeVisible({ timeout: 20_000 });
    await showOriginal.click();
    await expect.poll(() => page.locator('.hy-translation').count()).toBe(0);
    expect(pageErrors).toEqual([]);
  });

  test('replace mode keeps inline markup intact', async () => {
    const pageUrl = `${server.url}/page?mode=replace`;
    const control = await context.newPage();
    await control.goto(`chrome-extension://${extensionId}/options.html`);
    await control.evaluate(async () => {
      const stored = await chrome.storage.local.get('hySettings');
      const settings = stored.hySettings as Record<string, unknown>;
      settings.pageDisplayMode = 'replace';
      await chrome.storage.local.set({ hySettings: settings });
    });
    await control.close();

    const page = await context.newPage();
    await page.goto(pageUrl);
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.hyTranslateInstalled)).toBe('1');

    const control2 = await context.newPage();
    await control2.goto(`chrome-extension://${extensionId}/options.html`);
    await control2.evaluate(async (targetUrl) => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((candidate) => candidate.url === targetUrl);
      if (!tab?.id) throw new Error('Test tab not found');
      await chrome.tabs.sendMessage(tab.id, { type: 'content:translate-page' });
    }, pageUrl);
    await control2.close();

    await expect(page.locator('h1')).toHaveText('[ES] Hello world', { timeout: 30_000 });
    await expect(page.locator('.hy-translation')).toHaveCount(0);
    await expect(page.locator('p a')).toHaveText('here');
    await expect(page.locator('p a')).toHaveAttribute('href', '#here');

    const showOriginal = page.locator('.hy-page-progress button', { hasText: 'Show original' });
    await expect(showOriginal).toBeVisible({ timeout: 20_000 });
    await showOriginal.click();
    await expect(page.locator('h1')).toHaveText('Hello world');
    await expect(page.locator('p a')).toHaveText('here');
  });

  test('popup quick translation and options persistence work', async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.locator('#quick-input')).toBeVisible();
    await expect(popup.locator('#header-badge')).toHaveText('Server');

    await popup.fill('#quick-input', 'Hello from popup');
    await popup.click('#quick-translate');
    await expect(popup.locator('#quick-result-text')).toContainText(
      '[ES] Hello from popup',
      { timeout: 60_000 },
    );

    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    await expect(options.locator('#source-lang')).toHaveValue('en');
    await expect(options.locator('#target-lang')).toHaveValue('es');
    await options.selectOption('#target-lang', 'fr');
    await expect
      .poll(async () =>
        options.evaluate(async () => {
          const stored = await chrome.storage.local.get('hySettings');
          return (stored.hySettings as { targetLang?: string } | undefined)?.targetLang;
        }),
      )
      .toBe('fr');
  });
});
