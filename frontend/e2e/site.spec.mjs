import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { comparisonSeries, universityNames, wrapLabel } from '../lib/survey.mjs';

const BASE = '/projects/prodataviz';
const PAGES = ['', 'explorer/', 'classements/', 'comparer/', 'apprendre-sql/', 'sql-lab/', 'defis/', 'schema/', 'a-propos/'];
const PARIS_1 = '0751717J', PARIS_3 = '0751719L', LORRAINE = '0542493S';

const open = (page, path) => page.goto(`${BASE}/${path}`);
const field = (page, name) => page.getByRole('combobox', { name, exact: true });
/** The page is there and its data too. */
const settled = page => expect(page.locator('.loading')).toHaveCount(0);

test.describe('links', () => {
    for (const locale of ['fr', 'en']) {
        test(`every page opens in ${locale}, without an error or a sideways scroll @phone`, async ({ page }) => {
            test.slow();
            const problems = [], titles = new Set();
            page.on('pageerror', e => problems.push(e.message));
            page.on('response', r => { if (r.status() >= 400 && r.url().includes(BASE)) problems.push(`${r.status()} ${r.url()}`); });
            for (const path of PAGES) {
                const answer = await open(page, `${locale}/${path}`);
                expect(answer.status(), path).toBe(200);
                await expect(page.locator('h1')).toHaveCount(1);
                await expect(page.locator('html')).toHaveAttribute('lang', locale);
                titles.add(await page.title());
                if (locale === 'fr') await expect(page.locator('body')).not.toContainText(/dashboard|sql lab|ctrl\+enter|stack|insertion masters|\bERD\b/i);
                await settled(page);
                await expect(page.locator('.load-error')).toHaveCount(0);
                expect(await page.locator('.sidebar-logo img').evaluate(async img => { await img.decode(); return img.naturalWidth; }), path).toBeGreaterThan(0);
                await expect(page.locator('body')).not.toContainText(/MISSING_MESSAGE|(Common|Explorer|Defis|Comparer|Schema|About|Ranking)\.[a-z_]+/);
                expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
            }
            expect(problems).toEqual([]);
            expect([...titles]).toHaveLength(PAGES.length);
            expect([...titles][0]).toBe(`ProDataViz — ${locale === 'fr' ? 'Tableau de bord' : 'Dashboard'}`);
        });
    }

    test('every page in the sitemap is complete for search engines and shared links', async ({ page, request, baseURL }) => {
        test.slow();
        const SITE = 'https://tferhat.com', here = url => url.replace(SITE, baseURL);
        const plan = await request.get(`${BASE}/sitemap.xml`);
        expect(plan.status()).toBe(200);
        expect(plan.headers()['content-type']).toMatch(/xml/);
        const entries = await page.evaluate(xml => [...new DOMParser().parseFromString(xml, 'application/xml').querySelectorAll('url')].map(u => ({
            url: u.querySelector('loc').textContent,
            languages: Object.fromEntries([...u.getElementsByTagName('xhtml:link')].map(l => [l.getAttribute('hreflang'), l.getAttribute('href')])),
        })), await plan.text());
        // The pages of the site, in both languages, and nothing else.
        expect(entries.map(e => e.url).sort()).toEqual(['fr', 'en'].flatMap(l => PAGES.map(p => `${SITE}${BASE}/${l}/${p}`)).sort());

        const refused = [];
        page.on('console', m => { if (/content security policy|refused/i.test(m.text())) refused.push(m.text()); });
        const content = selector => page.locator(selector).getAttribute('content');
        for (const { url, languages } of entries) {
            // Without a redirection: the address given is the one that answers.
            const answer = await request.get(here(url), { maxRedirects: 0 });
            expect(answer.status(), url).toBe(200);
            // The links of the page are the only ones: no second list in the headers.
            expect(answer.headers().link ?? '').not.toContain('hreflang');
            await page.goto(here(url));
            const locale = await page.locator('html').getAttribute('lang');
            await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', url);
            expect(await page.locator('link[rel=alternate][hreflang]').evaluateAll(links => Object.fromEntries(links.map(l => [l.hreflang, l.getAttribute('href')])))).toEqual(languages);
            expect(languages[locale]).toBe(url);
            expect(entries.find(e => e.url === languages[locale === 'fr' ? 'en' : 'fr']).languages).toEqual(languages);

            expect(await content('meta[property="og:title"]')).toBe(await page.title());
            expect(await content('meta[property="og:description"]')).toBe(await content('meta[name=description]'));
            expect(await content('meta[property="og:url"]')).toBe(url);
            expect(await content('meta[property="og:type"]')).toBe('website');
            expect(await content('meta[property="og:locale"]')).toBe({ fr: 'fr_FR', en: 'en_GB' }[locale]);
            expect(await content('meta[name="twitter:card"]')).toBe('summary_large_image');
            expect((await content('meta[property="og:image:alt"]')).length).toBeGreaterThan(20);
            const image = await content('meta[property="og:image"]');
            const picture = await request.get(here(image)), bytes = await picture.body();
            expect(picture.headers()['content-type']).toBe('image/png');
            expect(bytes.length).toBeLessThan(200_000);
            // Width and height, as written in the PNG file.
            expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
            expect([await content('meta[property="og:image:width"]'), await content('meta[property="og:image:height"]')]).toEqual(['1200', '630']);

            const data = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
            expect(data).toMatchObject({ '@type': 'WebApplication', inLanguage: locale, url: `${SITE}${BASE}/${locale}/`, image, author: { name: 'Toufik Ferhat' } });
            await expect(page.locator('.site-author a')).toHaveAttribute('href', data.author.url);
            // The About page says the same of the project and of its source.
            if (url.endsWith('/a-propos/')) {
                const [source] = data.isBasedOn, main = page.locator('main');
                await expect(main).toContainText(data.description);
                await expect(main).toContainText(source.description);
                await expect(main.locator(`a[href="${source.url}"]`)).toBeVisible();
                expect(source.description.toLowerCase()).toContain(source.producer.name.toLowerCase());
            }
        }
        expect(refused).toEqual([]);
    });

    test('filters keep the address of their page, and a missing page has none', async ({ page }) => {
        await open(page, 'fr/explorer/?fragiles=1');
        await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', `https://tferhat.com${BASE}/fr/explorer/`);
        const answer = await open(page, 'fr/absente/');
        expect(answer.status()).toBe(404);
        await expect(page.locator('link[rel=canonical], meta[property^="og:"]')).toHaveCount(0);
        await expect(page.locator('meta[name=robots]').first()).toHaveAttribute('content', /noindex/);
    });

    for (const locale of ['fr', 'en']) {
        test(`nothing is wider than the screen in ${locale}, from 360 to 1440 px`, async ({ page }) => {
            test.slow();
            const wide = [];
            for (const path of [...PAGES, 'defis/?defi=7', 'explorer/?fragiles=1']) {
                await open(page, `${locale}/${path}`);
                await settled(page);
                for (const width of [1440, 1280, 768, 360]) {
                    await page.setViewportSize({ width, height: 800 });
                    // The charts follow the new width a little later: only what stays too wide counts.
                    let extra;
                    for (let tries = 0; tries < 20; tries++) {
                        await page.waitForTimeout(150);
                        extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
                        if (extra <= 0) break;
                    }
                    if (extra > 0) wide.push(`${path} at ${width}: ${extra} px`);
                }
            }
            expect(wide).toEqual([]);
        });
    }

    test('the API documentation opens from the site, and tries the public address', async ({ page }) => {
        const problems = [];
        page.on('pageerror', e => problems.push(e.message));
        page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
        // Leaving the site cancels the pages it was loading ahead (_rsc).
        page.on('requestfailed', r => { if (!r.url().includes('_rsc=')) problems.push(r.url()); });
        await open(page, 'fr/a-propos/');
        await page.getByRole('link', { name: "Documentation de l'API" }).click();
        await expect(page).toHaveURL(new RegExp(`${BASE}/api/docs$`));
        await expect(page.locator('.opblock').first()).toBeVisible({ timeout: 20000 }); // Swagger UI comes from its CDN
        expect(problems).toEqual([]);

        const route = page.locator('.opblock', { hasText: '/api/domaines' }).first();
        await route.click();
        await route.getByRole('button', { name: 'Try it out' }).click();
        const call = page.waitForResponse(r => r.url().endsWith('/api/domaines'));
        await route.getByRole('button', { name: 'Execute', exact: true }).click();
        const answer = await call;
        expect(new URL(answer.url()).pathname).toBe(`${BASE}/api/domaines`);
        expect(answer.status()).toBe(200);
    });

    test('the old addresses of the API documentation still lead to it', async ({ request }) => {
        for (const [path, to] of [['docs', 'docs'], ['redoc', 'docs'], ['openapi.json', 'openapi.json']]) {
            const answer = await request.get(`${BASE}/${path}`);
            expect(answer.status(), path).toBe(200);
            expect(new URL(answer.url()).pathname, path).toBe(`${BASE}/api/${to}`);
        }
    });

    test('the menu follows the language and marks the page @phone', async ({ page }) => {
        await open(page, 'en/explorer/');
        const menu = page.getByRole('button', { name: 'Menu' });
        const small = await menu.isVisible();
        if (small) {
            await expect(menu).toHaveAttribute('aria-expanded', 'false');
            await expect(page.getByRole('link', { name: 'Rankings' })).toBeHidden();
            await menu.press('Enter');
        }
        await expect(page.getByRole('link', { name: 'Explorer' })).toHaveAttribute('aria-current', 'page');
        await page.getByRole('link', { name: 'Rankings' }).press('Enter');
        await expect(page).toHaveURL(/\/en\/classements\/$/);
        if (small) await expect(page.getByRole('link', { name: 'Rankings' })).toBeHidden();
    });
});

test.describe('charts', () => {
    // What is drawn on the canvases: the texts with their place, and the curves.
    const watch = page => page.addInitScript(() => {
        window.drawn = { texts: [], curves: 0 };
        const { fillText } = CanvasRenderingContext2D.prototype;
        CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
            const { a, e } = this.getTransform();
            const width = this.measureText(text).width * a;
            const left = e + x * a - { left: 0, start: 0, center: width / 2, right: width, end: width }[this.textAlign];
            window.drawn.texts.push({ text, cut: left < -1 || left + width > this.canvas.width + 1 });
            return fillText.call(this, text, x, y, ...rest);
        };
        for (const type of [CanvasRenderingContext2D, Path2D]) {
            const { bezierCurveTo } = type.prototype;
            type.prototype.bezierCurveTo = function (...args) { window.drawn.curves++; return bezierCurveTo.apply(this, args); };
        }
    });
    const LONG_NAMES = 'annee=2014&ids=0900424X,0341088Y,0593279U,0781944P,0381839T';

    for (const path of ['', 'classements/', `comparer/?${LONG_NAMES}`]) {
        test(`write every name in full, without curves, on ${path || 'the dashboard'} @phone`, async ({ page }) => {
            await watch(page);
            await open(page, `fr/${path}`);
            await settled(page);
            await expect(page.locator('canvas')).toHaveCount(2);
            await expect.poll(() => page.evaluate(() => window.drawn.texts.length)).toBeGreaterThan(20);
            const { texts, curves } = await page.evaluate(() => window.drawn);
            expect(texts.filter(({ text, cut }) => cut || text.includes('…'))).toEqual([]);
            expect(curves).toBe(0);
        });
    }

    test('name the compared universities even without the list to choose from', async ({ page }) => {
        await watch(page);
        await page.route('**/api/etablissements', r => r.fulfill({ status: 503, body: 'down' }));
        await open(page, 'fr/comparer/');
        await expect(page.locator('canvas')).toHaveCount(2);
        await expect.poll(() => page.evaluate(() => window.drawn.texts.length)).toBeGreaterThan(20);
        const drawn = await page.evaluate(() => window.drawn.texts.map(({ text }) => String(text)));
        expect(drawn).not.toContain('undefined');
        expect(new Set(drawn.filter(text => text === 'Lille' || text === 'Strasbourg')).size).toBe(2);
    });
});

test.describe('dashboard and rankings', () => {
    test('names the national value, and the simple mean with its coverage', async ({ page }) => {
        await open(page, 'fr/');
        const card = page.locator('.chart-container').filter({ hasText: 'Salaire net médian en informatique' });
        await card.getByText('Voir les valeurs').click();
        await expect(card.getByRole('columnheader', { name: 'Valeur nationale publiée' })).toBeVisible();
        await expect(card.getByRole('row', { name: /^2017/ })).toHaveText(/2017\s*2\s330\s€\s*2\s359,4\s€\s*16 universités sur 53/);
        await expect(page.locator('.kpi-card').filter({ hasText: 'Disciplines' })).toContainText('16');
        await expect(page.locator('.kpi-card').filter({ hasText: 'Observations' })).toContainText(/19\s242/);
    });

    test('never ranks a total among its details, and says the discipline', async ({ page }) => {
        for (const path of ['fr/', 'fr/classements/']) {
            await open(page, path);
            const card = page.locator('.chart-container').filter({ hasText: /salaires nets médians/i });
            await card.getByText('Voir les valeurs').click();
            await expect(card.getByRole('row').nth(1)).toContainText('Lorraine');
            await expect(card.getByRole('row').nth(1)).toContainText('Informatique');
            await expect(card.getByRole('table')).not.toContainText('Ensemble');
        }
    });

    test('shows the national value of the chosen discipline', async ({ page }) => {
        await open(page, 'fr/classements/');
        await field(page, 'Discipline').selectOption({ label: 'Informatique' });
        await field(page, 'Année').selectOption('2017');
        await expect(page).toHaveURL(/discipline=disc16&annee=2017/);
        await expect(page.getByText(/Valeur nationale publiée : 2\s330\s€/)).toBeVisible();
        await expect(field(page, 'Discipline').locator('option', { hasText: 'Ensemble sciences humaines' })).toContainText('(total)');
    });
});

test.describe('failures', () => {
    const cases = [
        ['fr/', '**/api/**'],
        ['fr/classements/', '**/api/analytics/**'],
        [`fr/comparer/?ids=${PARIS_1},${LORRAINE}`, '**/api/analytics/**'],
        ['fr/explorer/', '**/api/statistiques**'],
        ['fr/defis/', '**/api/sql/challenges**'],
        ['fr/defis/?defi=3', '**/api/sql/challenges/3**'],
        ['fr/schema/', '**/api/sql/schema'],
        ['fr/a-propos/', '**/api/**'],
        ['fr/sql-lab/', '**/api/sql/schema'],
    ];
    for (const [path, route] of cases) {
        test(`${path} says it and tries again`, async ({ page }) => {
            await page.route(route, r => r.fulfill({ status: 503, body: 'down' }));
            await open(page, path);
            await expect(page.locator('.load-error').first()).toContainText("Les données ne sont pas arrivées. Le serveur a renvoyé une erreur.");
            await settled(page);
            await expect(page.locator('.kpi-value')).toHaveCount(0);
            await page.unroute(route);
            for (let left = await page.locator('.load-error').count(); left > 0; left--) {
                await page.getByRole('button', { name: 'Réessayer' }).first().click();
                await expect(page.locator('.load-error')).toHaveCount(left - 1);
            }
            await settled(page);
        });
    }

    test('an API that never answers ends in an error', async ({ page }) => {
        await page.clock.install();
        await page.route('**/api/statistiques**', () => {});
        await Promise.all([page.waitForRequest('**/api/statistiques**'), open(page, 'en/explorer/')]);
        await expect(page.locator('.loading')).toBeVisible();
        await page.clock.fastForward(16000);
        await expect(page.locator('.load-error')).toContainText('The server is taking too long to answer.');
        await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    });

    test('a refused filter does not print the answer of the API', async ({ page }) => {
        await open(page, 'fr/explorer/?discipline=disc99');
        await expect(page.locator('.load-error, .empty-state')).toBeVisible();
        await expect(page.locator('body')).not.toContainText('[object Object]');
        await page.getByRole('button', { name: 'Effacer les filtres' }).click();
        await expect(page.getByRole('row').nth(1)).toBeVisible();
    });
});

test.describe('comparison', () => {
    test('keeps a university without data, with the reason @phone', async ({ page }) => {
        await open(page, `fr/comparer/?ids=${PARIS_1},${PARIS_3},${LORRAINE}&annee=2018&discipline=disc16`);
        await expect(page.locator('.scope')).toContainText('2018 · 30 mois après le diplôme · Master LMD · Informatique');
        const row = id => page.locator(`[data-university="${id}"]`);
        await expect(row(PARIS_1)).toContainText('Moins de 30 répondants');
        await expect(row(PARIS_3)).toContainText("Discipline absente de l'enquête pour cette université");
        await expect(row(LORRAINE)).toContainText(/2\s560\s€/);
        await expect(page.getByRole('row', { name: /^Valeur nationale publiée/ })).toContainText(/2\s350\s€/);
        await expect(page.getByText('en euros par mois')).toBeVisible();
    });

    test('starts with three universities that publish everything, until they are removed', async ({ page }) => {
        await open(page, 'fr/comparer/');
        await expect(page.locator('[data-university]')).toHaveCount(3);
        await expect(page.locator('[data-university] .absent')).toHaveCount(0);
        for (const name of ['Lille', 'Aix-Marseille', 'Strasbourg']) await page.getByRole('button', { name: `Retirer ${name}` }).click();
        await expect(page.getByText('Choisissez au moins 2 universités')).toBeVisible();
        await page.reload();
        await expect(page.getByText('Choisissez au moins 2 universités')).toBeVisible();
    });

    test('is chosen with the keyboard and stays in the address', async ({ page }) => {
        await open(page, 'fr/comparer/?ids=');
        await expect(page.getByText('Choisissez au moins 2 universités')).toBeVisible();
        for (const name of ['Lorraine', 'Evry']) {
            await page.getByRole('searchbox').fill(name);
            await page.getByRole('checkbox', { name: new RegExp(name === 'Evry' ? 'Évry' : name) }).press('Space');
        }
        await field(page, 'Situation').selectOption('18');
        await expect(page.locator('.scope')).toContainText('18 mois après le diplôme · Master LMD · Toutes les disciplines');
        await expect(page.locator('.scope')).toContainText('Moyenne simple');
        await expect(page.getByRole('row', { name: /^Disciplines communes/ })).toBeVisible();
        await page.reload();
        await expect(page.getByRole('button', { name: 'Retirer Lorraine' })).toBeVisible();
        await expect(field(page, 'Situation')).toHaveValue('18');
    });

    test('takes the degree of the discipline, and shows it', async ({ page }) => {
        await open(page, `fr/comparer/?ids=${PARIS_1},${LORRAINE}`);
        await field(page, 'Discipline').selectOption({ label: 'Masters enseignement (total en 2011)' });
        await expect(page.locator('.scope')).toContainText('Master enseignement');
        await expect(field(page, 'Diplôme')).toHaveValue('ens');
    });

    test('draws a hole for a missing value, never a zero', () => {
        const { percentages, salaries } = comparisonSeries([
            { id: 'a', taux_insertion: null, salaire_net_median: null },
            { id: 'b', taux_insertion: 90, emplois_cadre: null, emplois_stables: 0, emplois_temps_plein: 80, emplois_hors_region: 20, salaire_net_median: 2000 },
        ]);
        expect(percentages).toEqual([{ id: 'b', index: 1, values: [90, null, 0, 80, 20] }]);
        expect(salaries).toEqual([null, 2000]);
    });

    test('writes long names on several lines, whole', () => {
        expect(wrapLabel('Versailles Saint-Quentin-en-Yvelines', 18)).toEqual(['Versailles Saint-', 'Quentin-en-', 'Yvelines']);
        expect(wrapLabel('Toulouse 3 - Paul Sabatier', 17)).toEqual(['Toulouse 3 - Paul', 'Sabatier']);
        expect(wrapLabel('Lille', 17)).toEqual(['Lille']);
    });

    test('tells apart two universities with the same name', () => {
        expect(universityNames([
            { id: '1', nom: 'Nantes', premiere_annee: '2010', derniere_annee: '2018' },
            { id: '2', nom: 'Nantes', premiere_annee: '2019', derniere_annee: '2020' },
            { id: '3', nom: 'Angers', premiere_annee: '2010', derniere_annee: '2020' },
        ])).toEqual({ 1: 'Nantes (2010–2018)', 2: 'Nantes (2019–2020)', 3: 'Angers' });
    });
});

test.describe('explorer', () => {
    test('keeps filters, sort and page in the address @phone', async ({ page }) => {
        await open(page, 'fr/explorer/');
        await field(page, 'Université').selectOption({ label: 'Lorraine' });
        await page.getByRole('button', { name: 'Salaire €' }).click();
        await page.getByRole('button', { name: /Suivant/ }).click();
        await expect(page).toHaveURL(new RegExp(`etablissement=${LORRAINE}.*tri=salaire_net_median.*page=2`));
        await expect(page.locator('.pager')).toContainText('51–100');
        await page.goBack();
        await expect(page.locator('.pager')).toContainText('1–50');
        await page.goForward();
        await expect(page.locator('.pager')).toContainText('51–100');

        await page.reload();
        await expect(page.locator('.pager')).toContainText('51–100');
        await expect(field(page, 'Université')).toHaveValue(LORRAINE);
        await expect(page.getByRole('columnheader', { name: 'Salaire €' })).toHaveAttribute('aria-sort', 'descending');
        // Next.js then loads the page once more: its stored state does not know our pushState.
        await page.goBack();
        await expect(page.locator('.pager')).toContainText('1–50');
    });

    test('a new filter starts again at the first page', async ({ page }) => {
        await open(page, 'fr/explorer/?page=3');
        await expect(page.locator('.pager')).toContainText('101–150');
        await field(page, 'Année').selectOption('2020');
        await expect(page).toHaveURL(/\?annee=2020$/);
        await expect(page.locator('.pager')).toContainText('1–50');
    });

    test('the choices follow a change of language', async ({ page }) => {
        await open(page, 'fr/explorer/?annee=2015&discipline=disc16');
        await page.getByRole('button', { name: 'EN English' }).click();
        await expect(page).toHaveURL(/\/en\/explorer\/\?annee=2015&discipline=disc16/);
        await expect(field(page, 'Year')).toHaveValue('2015');
    });

    test('counts the fragile rows and includes them on request', async ({ page }) => {
        await open(page, 'fr/explorer/?annee=2020&discipline=disc16');
        const status = page.locator('.table-tools').getByRole('status');
        await expect(status).toHaveText('102 lignes. 8 autres lignes, fragiles ou inexploitables, sont écartées.');
        await page.getByLabel('Inclure les lignes fragiles').press('Space');
        await expect(status).toHaveText('110 lignes. Lignes fragiles ou inexploitables comprises.');
        await expect(page).toHaveURL(/fragiles=1/);
        await page.getByRole('button', { name: /Suivant/ }).click();
        await page.getByRole('button', { name: /Suivant/ }).click();
        await expect(page.locator('.pager')).toContainText('101–110');
    });

    test('exports the rows on screen, all pages', async ({ page }) => {
        await open(page, 'fr/explorer/?annee=2020&discipline=disc16');
        const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Exporter en CSV' }).click()]);
        const lines = readFileSync(await download.path(), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).filter(l => !l.startsWith('#'));
        expect(lines).toHaveLength(103); // the header and the 102 rows announced
    });
});

test('the paragraphs of a lesson stay apart', async ({ page }) => {
    await open(page, 'fr/apprendre-sql/');
    await expect(page.locator('.learn-theory').first()).toHaveCSS('white-space', 'pre-line');
});

for (const path of ['sql-lab/', 'defis/?defi=1', 'apprendre-sql/']) {
    test(`Ctrl+Enter sends what the editor holds, however fast it comes, on ${path}`, async ({ page }) => {
        await open(page, `fr/${path}`);
        await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 20000 });
        const sent = page.waitForRequest(r => r.method() === 'POST' && r.url().includes('/api/sql/'));
        await page.evaluate(() => {
            const [editor] = window.monaco.editor.getEditors();
            editor.setValue('SELECT 42');
            editor.trigger('test', editor.getAction('execute-query').id);
        });
        expect((await sent).postDataJSON().sql).toBe('SELECT 42');
    });
}

test.describe('challenges', () => {
    test('shows the query of the solution, before any answer @phone', async ({ page }) => {
        await open(page, 'fr/defis/');
        await page.getByRole('button', { name: /Lister les académies/ }).press('Enter');
        await expect(page).toHaveURL(/defi=1$/);
        await page.getByRole('button', { name: 'Voir la solution' }).press('Enter');
        await expect(page.locator('.solution-sql')).toHaveText('SELECT id, nom\nFROM academie\nORDER BY nom');
        await page.goBack();
        await expect(page.getByRole('button', { name: /Lister les académies/ })).toBeVisible();
    });

    test('says why an answer that counts the totals twice is refused', async ({ page, request }) => {
        const { sql } = await (await request.get(`${BASE}/api/sql/challenges/7/solution`)).json();
        await open(page, 'fr/defis/?defi=7');
        const editor = page.locator('.monaco-editor');
        await expect(editor).toBeVisible({ timeout: 20000 });
        await editor.click();
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.insertText(sql.replace(' AND s.est_total = 0', ''));
        await page.keyboard.press('ControlOrMeta+Enter');
        await expect(page.getByText('Résultat incorrect')).toBeVisible();
        await expect(page.getByText('Écartez les totaux avec est_total = 0.')).toBeVisible();
    });

    test('keeps the progress in the browser, until it is erased', async ({ page }) => {
        await open(page, 'fr/defis/?defi=1');
        const editor = page.locator('.monaco-editor');
        await expect(editor).toBeVisible({ timeout: 20000 }); // Monaco comes from its CDN
        await editor.click();
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.insertText('SELECT id, nom FROM academie ORDER BY nom');
        await page.keyboard.press('ControlOrMeta+Enter'); // the text just typed, not the first one
        await expect(page.getByText('Résultat CORRECT')).toBeVisible();

        await open(page, 'fr/defis/');
        await expect(page.getByText('Progression : 1/20 défis résolus')).toBeVisible();
        await expect(page.getByRole('button', { name: /Lister les académies/ })).toContainText('Résolu');
        page.on('dialog', d => d.accept());
        await page.getByRole('button', { name: 'Effacer ma progression' }).click();
        await expect(page.getByText('Progression : 0/20 défis résolus')).toBeVisible();
        await page.reload();
        await settled(page);
        await expect(page.getByText('Progression : 0/20 défis résolus')).toBeVisible();
    });
});

test.describe('the database described', () => {
    test('volumes, columns and indexes are those of the base', async ({ page }) => {
        await open(page, 'fr/schema/');
        const table = page.getByRole('button', { name: /^statistique/ });
        await expect(table).toContainText(/19\s242 lignes, 25 colonnes/);
        await table.press('Enter');
        await expect(page.locator('.schema-columns-list')).toContainText('est_total');
        await page.getByRole('button', { name: 'Vue détaillée' }).click();
        await expect(page.locator('.schema-index-grid')).toContainText('idx_stat_salaire');
    });

    test('the 2021-2022 project is not the 2026 application', async ({ page }) => {
        await open(page, 'fr/a-propos/');
        await expect(page.locator('.facts')).toContainText(/19\s603/);
        const history = page.locator('.card').filter({ hasText: 'Histoire du projet' });
        await expect(history).toContainText('Asma Dagmoune modélisent');
        await expect(history).toContainText("2026 : l'application actuelle");
    });
});
