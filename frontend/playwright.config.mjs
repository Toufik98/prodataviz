import { defineConfig, devices } from '@playwright/test';

/**
 * The real site and the real API, behind the same paths as in production (e2e/proxy.mjs).
 * Both must be running: FRONTEND (default http://127.0.0.1:3000) and BACKEND (http://127.0.0.1:8000).
 */
const PORT = process.env.E2E_PORT || 4000;

export default defineConfig({
    testDir: './e2e',
    outputDir: process.env.E2E_OUTPUT || './test-results',
    forbidOnly: Boolean(process.env.CI),
    retries: process.env.CI ? 1 : 0,
    workers: 2, // the API runs few queries at once
    reporter: 'list',
    expect: { timeout: 10_000 }, // a busy machine can hold a page for more than the usual 5 s
    use: { baseURL: `http://127.0.0.1:${PORT}`, contextOptions: { reducedMotion: 'reduce' }, trace: 'retain-on-failure' },
    projects: [
        { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
        { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 740 }, hasTouch: true }, grep: /@phone/ },
    ],
    webServer: {
        command: 'node e2e/proxy.mjs',
        url: `http://127.0.0.1:${PORT}/projects/prodataviz/fr/`,
        env: { PORT: String(PORT) },
        reuseExistingServer: false,
    },
});
