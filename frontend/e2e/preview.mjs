/**
 * Draws public/apercu-fr.png and apercu-en.png, the pictures of shared links: the first chart of the dashboard, with its real data.
 * Run it again when that chart changes, with the site and its API behind e2e/proxy.mjs: SITE=http://127.0.0.1:4000 npm run preview
 */
import { chromium } from '@playwright/test';

const SITE = process.env.SITE || 'http://127.0.0.1:4000';
const browser = await chromium.launch();
for (const locale of ['fr', 'en']) {
    // Drawn at half size on a dense screen: the texts of the chart come out twice as big.
    const page = await browser.newPage({ viewport: { width: 600, height: 315 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    await page.goto(`${SITE}/projects/prodataviz/${locale}/`);
    await page.addStyleTag({ content: `
        .sidebar, .page-header, .kpi-grid, .site-author, .main-content > :not(.grid-2), .grid-2 > :nth-child(2), .chart-note, details { display: none !important; }
        body { overflow: hidden; }
        .main-content { margin: 0; padding: 0; }
        .grid-2 { display: block; margin: 0 !important; }
        .grid-2 > :first-child { height: 315px; border: 0; border-radius: 0; padding: 48px 24px 12px; }
        .grid-2 > :first-child::before { content: "ProDataViz"; position: absolute; top: 16px; left: 24px; font-size: 21px; font-weight: 800; }
        .grid-2 h2, .grid-2 h3 { font-size: 16.5px !important; white-space: nowrap; }
        .grid-2 :is(h2, h3) svg, .grid-2 :is(h2, h3) ~ svg { display: none; }
        .grid-2 canvas { max-height: 210px; }
        .grid-2 div:has(> canvas) { height: 210px !important; }` });
    await page.locator('canvas').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: new URL(`../public/apercu-${locale}.png`, import.meta.url).pathname });
}
await browser.close();
