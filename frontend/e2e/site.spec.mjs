import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { checkAnswer } from '../lib/checkAnswer.mjs';
import { RELOADED } from '../lib/reloaded.mjs';
import { comparisonSeries, universityNames, wrapLabel } from '../lib/survey.mjs';

const BASE = '/projects/prodataviz';
const PAGES = ['', 'explorer/', 'classements/', 'comparer/', 'apprendre-sql/', 'sql-lab/', 'defis/', 'schema/', 'a-propos/'];
const LICENCE = 'https://www.etalab.gouv.fr/wp-content/uploads/2017/04/ETALAB-Licence-Ouverte-v2.0.pdf';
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
            await expect(page.locator('.site-author a').first()).toHaveAttribute('href', data.author.url);
            // The project of 2021-2022 was made by two people: the line says it, and leads to the page that names them.
            await expect(page.locator('.site-author')).toHaveText(locale === 'fr'
                ? "Version 2026 par Toufik Ferhat, d'après un projet à deux de 2021-2022."
                : '2026 version by Toufik Ferhat, based on a two-person project from 2021–2022.');
            await expect(page.locator('.site-author a').last()).toHaveAttribute('href', `${BASE}/${locale}/a-propos/`);
            // The About page says the same of the project and of its source.
            if (url.endsWith('/a-propos/')) {
                const [source] = data.isBasedOn, main = page.locator('main');
                await expect(main).toContainText(data.description);
                await expect(main).toContainText(source.description);
                await expect(main.locator(`a[href="${source.url}"]`)).toBeVisible();
                // The credit the open licence asks for: producer, data, date, licence. And no approval by the ministry.
                expect(source).toMatchObject({ license: LICENCE, dateModified: '2023-10-30' });
                const credit = main.locator('.about-text', { has: page.locator(`a[href="${source.license}"]`) });
                for (const text of [source.producer.name, source.name, 'Licence Ouverte v2.0', locale === 'fr' ? '30 octobre 2023' : '30 October 2023',
                    locale === 'fr' ? "le ministère ne l'a ni validé ni approuvé" : 'the ministry has neither reviewed nor endorsed it']) {
                    await expect(credit).toContainText(text, { ignoreCase: true });
                }
                await expect(credit.locator(`a[href="${source.url}"]`)).toHaveText(new RegExp(source.name));
                expect(data.license, 'the licence is that of the data, not of the site').toBeUndefined();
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
            const wide = []; // the first five: each one is waited for, and the test must end to name them
            pages: for (const path of [...PAGES, 'defis/?defi=7', 'explorer/?fragiles=1']) {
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
                    if (wide.length === 5) break pages;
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
        await expect(page.locator('.chip')).toHaveText(['Lille', 'Aix-Marseille', 'Strasbourg']);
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

test('nothing is hidden or cut in the menu, the lessons and the workshop, on a small laptop', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const locale of ['fr', 'en']) {
        await open(page, `${locale}/apprendre-sql/`);
        const about = page.getByRole('link', { name: locale === 'fr' ? 'À propos' : 'About' });
        expect(await about.evaluate(link => {
            const { top, bottom, left } = link.getBoundingClientRect();
            return [top + 1, bottom - 1].every(y => link.contains(document.elementFromPoint(left + 30, y)));
        }), locale).toBe(true);
        expect(await page.locator('.learn-lesson-title').evaluateAll(titles => titles.filter(t => t.scrollWidth > t.clientWidth).map(t => t.textContent))).toEqual([]);
    }
    await open(page, 'fr/sql-lab/');
    await expect(page.locator('.row-count')).toHaveCount(7);
    expect(await page.locator('.schema-table-name').evaluateAll(buttons => buttons.filter(b => b.scrollWidth > b.clientWidth).map(b => b.textContent))).toEqual([]);
});

test('equal values share a rank, and the page says how many are not shown', async ({ page }) => {
    await open(page, 'fr/classements/');
    const card = page.locator('.chart-container').filter({ hasText: "15 premières valeurs" }).last();
    await expect(card).toContainText('11 autres lignes sont à égalité avec la dernière montrée.');
    await card.getByText('Voir les valeurs').click();
    await expect(card.getByRole('row').nth(15).getByRole('cell').first()).toHaveText('1');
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

/** Puts a query in the editor of the page, and runs it. */
async function answer(page, sql) {
    await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 20000 }); // Monaco comes from its CDN
    await page.evaluate(text => window.monaco.editor.getEditors()[0].setValue(text), sql);
    await page.locator('.monaco-editor').first().click();
    await page.keyboard.press('ControlOrMeta+Enter');
}

test.describe('the editor', () => {
    const TYPED = 'SELECT nom, id FROM academie WHERE id IS NOT NULL ORDER BY nom DESC LIMIT 12';

    for (const path of ['sql-lab/', 'defis/?defi=1', 'apprendre-sql/']) {
        test(`keeps every letter typed at 60 ms per key on a slow machine, on ${path}`, async ({ page }) => {
            test.slow();
            await open(page, `fr/${path}`);
            const editor = page.locator('.monaco-editor').first();
            await expect(editor).toBeVisible({ timeout: 20000 });
            await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
            await editor.click();
            await page.keyboard.press('ControlOrMeta+A');
            await page.keyboard.type(TYPED, { delay: 60 });
            const sent = page.waitForRequest(r => r.method() === 'POST' && r.url().includes('/api/sql/'));
            await page.keyboard.press('ControlOrMeta+Enter');
            expect((await sent).postDataJSON().sql).toBe(TYPED);
            expect(await page.evaluate(() => window.monaco.editor.getEditors()[0].getValue())).toBe(TYPED);
        });
    }

    test('stays empty once emptied, and starts again on request', async ({ page }) => {
        await open(page, 'fr/apprendre-sql/');
        const editor = page.locator('.monaco-editor').first();
        await expect(editor).toBeVisible({ timeout: 20000 });
        const text = () => page.evaluate(() => window.monaco.editor.getEditors()[0]?.getValue());
        expect(await text()).toBe('SELECT ');
        await editor.click();
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.press('Delete');
        await page.waitForTimeout(300);
        expect(await text()).toBe('');
        await page.keyboard.type('SELECT code, nom FROM domaine', { delay: 20 });
        const sent = page.waitForRequest(r => r.method() === 'POST');
        await page.getByRole('button', { name: 'Vérifier ma réponse' }).click(); // the button sends the same text
        expect((await sent).postDataJSON().sql).toBe('SELECT code, nom FROM domaine');
        await expect(page.getByText('Votre requête retourne les bons résultats.')).toBeVisible();
        await page.getByRole('button', { name: 'Réinitialiser' }).click();
        await expect.poll(text).toBe('SELECT ');
        await page.getByRole('button', { name: /WHERE — Filtrer les données/ }).click();
        await expect.poll(text).toBe('SELECT code, nom\nFROM discipline\nWHERE ');
    });

    for (const [path, start] of [['sql-lab/', /^-- Écrivez votre requête SQL ici[^]*LIMIT 10;$/], ['defis/?defi=1', /^-- Écrivez votre requête ici\nSELECT$/]]) {
        test(`gives the first text back on request, on ${path}`, async ({ page }) => {
            await open(page, `fr/${path}`);
            await answer(page, 'SELECT id FROM');
            await expect(page.getByRole('alert').filter({ hasText: /SQL/ })).toBeVisible();
            await page.reload();
            const text = () => page.evaluate(() => window.monaco?.editor.getEditors()[0]?.getValue());
            await expect.poll(text, { timeout: 20000 }).toBe('SELECT id FROM');
            await page.getByRole('button', { name: 'Réinitialiser' }).click();
            await expect.poll(text).toMatch(start);
            await page.reload();
            await expect.poll(text, { timeout: 20000 }).toMatch(start);
        });
    }

    test('a query sent during another one runs right after', async ({ page }) => {
        const received = [];
        let free;
        const held = new Promise(resolve => { free = resolve; });
        await page.route('**/api/sql/execute**', async route => {
            received.push(route.request().postDataJSON().sql);
            if (received.length === 1) await held;
            await route.continue();
        });
        await open(page, 'fr/sql-lab/');
        for (const sql of ['SELECT 1', 'SELECT 2', 'SELECT 3 AS dernier']) await answer(page, sql);
        expect(received).toEqual(['SELECT 1']);
        free();
        await expect(page.getByRole('columnheader', { name: 'dernier' })).toBeVisible();
        expect(received).toEqual(['SELECT 1', 'SELECT 3 AS dernier']); // one at a time, the last one asked
        await expect(page.getByRole('button', { name: 'Exécuter' })).toBeEnabled();
    });
});

test.describe('a delivery while a page is open', () => {
    const isScript = url => url.pathname.startsWith(`${BASE}/_next/static/`) && url.pathname.endsWith('.js');

    /** The scripts that the page of the challenges needs and that the one of the rankings does not have. */
    async function scriptsOfChallenges(browser, baseURL) {
        const lists = [];
        for (const path of ['classements/', 'defis/']) {
            const context = await browser.newContext({ baseURL });
            const page = await context.newPage();
            await open(page, `fr/${path}`);
            lists.push(await page.evaluate(() => [...document.querySelectorAll('script[src]')].map(s => new URL(s.src).pathname)));
            await context.close();
        }
        const own = lists[1].filter(path => !lists[0].includes(path));
        expect(own.length).toBeGreaterThan(0);
        return own;
    }

    test('opens a challenge from the list without asking for another file', async ({ page }) => {
        await open(page, 'fr/defis/');
        await expect(page.getByRole('button', { name: /Lister les académies/ })).toBeVisible();
        await page.waitForLoadState('networkidle');
        await page.route(isScript, r => r.fulfill({ status: 404, body: '' }));
        await page.getByRole('button', { name: /Lister les académies/ }).click();
        await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 20000 });
    });

    for (const lasting of [false, true]) {
        test(`a missing file reloads the page once, ${lasting ? 'then says it' : 'and loses nothing'}`, async ({ page, browser, baseURL }) => {
            test.slow();
            const gone = await scriptsOfChallenges(browser, baseURL);
            await open(page, 'fr/defis/?defi=1');
            await answer(page, 'SELECT id, nom FROM academie ORDER BY nom');
            await expect(page.getByText('Résultat CORRECT')).toBeVisible();
            await page.evaluate(() => window.monaco.editor.getEditors()[0].setValue('SELECT 1 -- à finir'));

            let missing = true, loads = 0;
            await page.route(url => gone.includes(url.pathname), r => (missing ? r.fulfill({ status: 404, body: '' }) : r.continue()));
            await open(page, 'fr/classements/');
            page.on('request', r => {
                if (!r.isNavigationRequest()) return;
                loads++;
                missing = lasting;
            });
            await page.getByRole('link', { name: 'Défis SQL' }).click();

            if (lasting) {
                const message = page.getByRole('alert').filter({ hasText: "La page n'a pas pu s'afficher." });
                await expect(message).toBeVisible({ timeout: 20000 });
                await page.waitForTimeout(3000);
                expect(loads).toBe(1); // no loop
                await expect(page.getByText('Application error')).toHaveCount(0);
                await message.getByRole('button', { name: 'Recharger' }).click();
                await expect.poll(() => loads).toBe(2);
                await expect(message).toBeVisible({ timeout: 20000 });
                await page.waitForTimeout(1000);
                expect(loads).toBe(2);
                // The file is back: the menu leads there again.
                await page.unrouteAll();
                await page.getByRole('link', { name: 'Explorer' }).click();
                await expect(page.getByRole('heading', { level: 1, name: /Explorateur|Explorer/ })).toBeVisible();
                await page.getByRole('link', { name: 'Défis SQL' }).click();
            }
            await expect(page).toHaveURL(/\/fr\/defis\/$/);
            const challenge = page.getByRole('button', { name: /Lister les académies/ });
            await expect(challenge).toContainText('Résolu', { timeout: 20000 });
            if (!lasting) expect(loads).toBe(1);
            await challenge.click();
            await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 20000 });
            expect(await page.evaluate(() => window.monaco.editor.getEditors()[0].getValue())).toBe('SELECT 1 -- à finir');
        });
    }

    // The script of the page is missing at the first load, and the page has already reloaded by itself.
    const LOADER = /\/turbopack-[^/]*\.js$/;
    for (const locale of ['fr', 'en']) for (const [what, late, held] of [
        ['after the loader of the scripts came late', LOADER],
        ['after the style sheet came late', /\.css$/],
        ['while React still waits', LOADER, true],
    ]) {
        test(`the message of a missing file answers ${what}, in ${locale} @phone`, async ({ page, browser, baseURL }) => {
            const gone = await scriptsOfChallenges(browser, baseURL);
            await page.addInitScript(mark => window.sessionStorage.setItem(mark, '1'), RELOADED);
            let missing = true, loaded = false;
            page.on('load', () => { loaded = true; });
            await page.route(url => gone.includes(url.pathname), r => {
                if (!missing) return r.continue();
                if (!held || !loaded) return r.fulfill({ status: 404, body: '' });
                // The second try of the loader is never answered: React stops the clicks of the whole page.
            });
            await page.route(url => late.test(url.pathname), async r => { await new Promise(done => { setTimeout(done, 700); }); await r.continue(); });
            await open(page, `${locale}/defis/`);

            const reload = page.getByRole('button', { name: locale === 'fr' ? 'Recharger' : 'Reload' });
            await expect(reload).toBeVisible({ timeout: 20000 });
            const phone = page.viewportSize().width < 600;
            if (!held && phone) {
                await page.waitForTimeout(1500); // the loader tries twice, then React starts
                await page.getByRole('button', { name: 'Menu' }).tap();
                await expect(page.getByRole('link', { name: 'Explorer' })).toBeVisible();
                await page.keyboard.press('Escape');
            }
            page.on('request', r => { if (r.isNavigationRequest()) missing = false; }); // only a reload brings the file back
            await reload.focus();
            if (phone) await reload.tap(); else await page.keyboard.press('Enter');
            await expect(page.locator('main').getByRole('button', { name: locale === 'fr' ? /Lister les académies/ : /List.*academies/i })).toBeVisible({ timeout: 20000 });
        });
    }
});

test('a browser that keeps nothing is not told that the work is kept, and never reloads by itself', async ({ page, browser, baseURL }) => {
    const context = await browser.newContext({ baseURL });
    const other = await context.newPage();
    await open(other, 'fr/defis/');
    const scripts = await other.evaluate(() => [...document.querySelectorAll('script[src]')].map(s => new URL(s.src).pathname));
    await context.close();

    await page.addInitScript(() => {
        for (const name of ['sessionStorage', 'localStorage']) Object.defineProperty(window, name, { get() { throw new DOMException('refused', 'SecurityError'); } });
    });
    await page.route(url => url.pathname === scripts.at(-1), r => r.fulfill({ status: 404, body: '' }));
    let loads = 0;
    page.on('request', r => { if (r.isNavigationRequest()) loads++; });
    await open(page, 'fr/defis/');
    const message = page.getByRole('alert').filter({ hasText: "La page n'a pas pu s'afficher." });
    await expect(message).toBeVisible({ timeout: 20000 });
    await expect(message).not.toContainText('gardés');
    await page.waitForTimeout(1500);
    expect(loads).toBe(1);
});

test('the texts can be read without JavaScript', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
    const page = await context.newPage();
    for (const [path, title, text] of [
        ['fr/a-propos/', 'À propos', /Licence Ouverte v2\.0/], ['en/a-propos/', 'About', /Licence Ouverte v2\.0/],
        ['fr/apprendre-sql/', 'Apprendre SQL', /./], ['en/apprendre-sql/', 'Learn SQL', /./],
    ]) {
        await open(page, path);
        await expect(page.getByRole('heading', { level: 1 }), path).toContainText(title);
        await expect(page.locator('main p:visible').filter({ hasText: text }).nth(path.includes('sql') ? 1 : 0), path).toBeVisible();
    }
    await context.close();
});

test('the list of challenges does not jump when it arrives on a slow phone', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 360, height: 740 } });
    const page = await context.newPage();
    const network = await context.newCDPSession(page);
    await network.send('Network.enable');
    await network.send('Network.emulateNetworkConditions', { offline: false, latency: 80, downloadThroughput: 400e3, uploadThroughput: 200e3 });
    await page.addInitScript(() => {
        window.moved = 0;
        new PerformanceObserver(list => list.getEntries().forEach(e => { window.moved += e.value; })).observe({ type: 'layout-shift', buffered: true });
    });
    await open(page, 'fr/defis/');
    await expect(page.getByRole('button', { name: /Lister les académies/ })).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.moved)).toBeLessThan(0.05);
    await context.close();
});

test('the logo is resized once, then comes from the cache', async ({ request }) => {
    const html = await (await request.get(`${BASE}/fr/`)).text();
    const [, src] = html.match(/src="([^"]*_next\/image[^"]*)"/);
    expect(decodeURIComponent(src)).toContain('/static/media/');
    await request.get(src.replaceAll('&amp;', '&'));
    await expect.poll(async () => (await request.get(src.replaceAll('&amp;', '&'))).headers()['x-nextjs-cache']).toBe('HIT');
});

test.describe('lessons', () => {
    const DISC16 = "FROM statistique s JOIN etablissement e ON s.id_etablissement = e.id JOIN discipline d ON s.code_discipline = d.code JOIN enquete q ON s.id_enquete = q.id WHERE s.code_discipline = 'disc16'";
    const COUNTS = 'SELECT id_academie, COUNT(*) AS nb FROM etablissement GROUP BY id_academie';
    const RANKED = "SELECT a.nom, COUNT(e.id), RANK() OVER (ORDER BY COUNT(e.id) DESC) FROM academie a LEFT JOIN etablissement e ON a.id = e.id_academie GROUP BY a.id";
    // [lesson, a right answer that is not the solution, a wrong one, why]
    const cases = [
        [1, 'SELECT code, nom FROM domaine ORDER BY nom', 'SELECT nom, code FROM domaine', "pas dans l'ordre demandé : code, nom"],
        [2, "SELECT code, nom FROM discipline WHERE code_domaine = 'STS' ORDER BY nom DESC", "SELECT code, nom FROM discipline WHERE code_domaine = 'DEG'", 'Votre résultat a'],
        [3, 'SELECT annee, situation, diplome FROM enquete ORDER BY annee DESC, diplome, situation LIMIT 10', 'SELECT annee, situation, diplome FROM enquete LIMIT 10', 'il porte sur annee'],
        [5, `${COUNTS} ORDER BY nb DESC, id_academie DESC`, COUNTS, 'il porte sur nb'],
        [6, `${COUNTS} HAVING nb > 5 ORDER BY nb DESC, id_academie DESC`, `${COUNTS} HAVING nb >= 5 ORDER BY nb DESC`, 'Votre résultat a'],
        [8, `SELECT e.nom, d.nom, q.annee ${DISC16} AND q.annee = '2020' ORDER BY e.nom LIMIT 10`, `SELECT e.nom, d.nom, q.annee ${DISC16} AND q.annee = '2019' LIMIT 10`, "Cette ligne n'est pas attendue"],
        [10, `${RANKED} ORDER BY a.nom`, RANKED.replace('RANK', 'ROW_NUMBER'), "Cette ligne n'est pas attendue"],
    ];
    for (const [id, right, wrong, why] of cases) {
        test(`lesson ${id} accepts another right answer, and says why a wrong one is refused`, async ({ page }) => {
            await open(page, 'fr/apprendre-sql/');
            if (id > 1) await page.locator('.learn-lesson-btn').nth(id - 1).click();
            await answer(page, right);
            await expect(page.locator('.learn-feedback-correct')).toBeVisible();
            await answer(page, wrong);
            await expect(page.locator('.learn-feedback-wrong')).toContainText(why);
        });
    }

    test('erasing the progress also erases the answer on screen', async ({ page }) => {
        await open(page, 'fr/apprendre-sql/');
        await answer(page, 'SELECT code, nom FROM domaine');
        await expect(page.getByText('Votre requête retourne les bons résultats.')).toBeVisible();
        page.on('dialog', d => d.accept());
        await page.getByRole('button', { name: 'Effacer ma progression' }).click();
        await expect.poll(() => page.evaluate(() => window.monaco.editor.getEditors()[0]?.getValue())).toBe('SELECT ');
    });

    test('the result of an example stays with its lesson', async ({ page }) => {
        let free;
        const held = new Promise(resolve => { free = resolve; });
        await page.route('**/api/sql/execute**', async route => { await held; await route.continue(); });
        await open(page, 'fr/apprendre-sql/');
        await page.getByRole('button', { name: 'Exécuter' }).click();
        await page.locator('.learn-lesson-btn').nth(4).click();
        const arrived = page.waitForResponse('**/api/sql/execute**');
        free();
        await arrived;
        await page.waitForTimeout(500);
        await expect(page.locator('.learn-result-table')).toHaveCount(0);
        await page.getByRole('button', { name: 'Exécuter' }).click();
        await expect(page.locator('.learn-result-table')).toContainText('salaire_moyen');
    });

    test('an answer is compared with every row the exercise allows', () => {
        const table = (columns, ...rows) => ({ columns, rows: rows.map(row => Object.fromEntries(columns.map((name, i) => [name, row[i]]))) });
        const allowed = table(['an', 'nb'], [2020, 3], [2020, 2], [2019, 3], [2018, 1]);
        const check = (...rows) => checkAnswer(table(['an', 'nb'], ...rows), allowed, { limit: 2, sortedBy: [0] })?.[0] ?? null;
        expect(check([2020, 2], [2020, 3])).toBe(null);
        expect(check([2020, 3], [2019, 3])).toBe('why_order'); // not the two most recent
        expect(check([2020, 3], [2020, 3])).toBe('why_values'); // the same row twice
        expect(check([2020, 3])).toBe('why_rows');
        expect(check()).toBe('why_empty');
        expect(checkAnswer(table(['an'], [2020]), allowed)[0]).toBe('why_columns');
        expect(checkAnswer(table(['NB', 'an'], [3, 2020]), allowed)[0]).toBe('why_column_order');
        // Columns named like numbers keep their place, and the last digits of an average do not count.
        expect(checkAnswer(table(['2', '1'], ['a', 0.1 + 0.2]), table(['x', 'y'], ['a', 0.3]))).toBe(null);
    });
});

test.describe('from one answer to the next', () => {
    /** Keeps the answers of the API back, until the function returned is called. */
    async function hold(page) {
        let free;
        const held = new Promise(resolve => { free = resolve; });
        await page.route(/\/api\/sql\/(execute|challenges\/\d+\/submit)/, async route => { await held; await route.continue(); });
        return free;
    }

    for (const [path, sql, shown, button] of [
        ['defis/?defi=1', 'SELECT id, nom FROM academie ORDER BY nom', 'Résultat CORRECT', 'Vérification...'],
        ['sql-lab/', 'SELECT 42 AS premier', 'premier', 'Exécution...'],
        ['apprendre-sql/', 'SELECT code, nom FROM domaine', 'Votre requête retourne les bons résultats.', 'Vérification...'],
    ]) {
        test(`the former result is gone while the next one is awaited, on ${path}`, async ({ page }) => {
            await open(page, `fr/${path}`);
            await answer(page, sql);
            const former = page.locator('main').getByText(shown, { exact: shown === 'premier' }).last();
            await expect(former).toBeVisible();
            const free = await hold(page);
            await answer(page, 'SELECT 1 AS suivant');
            await expect(page.getByRole('button', { name: button })).toBeVisible();
            await expect(page.locator('main').getByText(shown, { exact: shown === 'premier' }).filter({ visible: true })).toHaveCount(0);
            free();
            await expect(page.getByRole('button', { name: button })).toHaveCount(0);
        });
    }

    for (const [path, sql, shown, button, name] of [
        ['defis/?defi=1', 'SELECT id, nom FROM academie ORDER BY nom', 'Résultat CORRECT', 'Vérification...', 'Soumettre'],
        ['sql-lab/', 'SELECT 42 AS premier', 'premier', 'Exécution...', 'Exécuter'],
        ['apprendre-sql/', 'SELECT code, nom FROM domaine', 'Votre requête retourne les bons résultats.', 'Vérification...', 'Vérifier ma réponse'],
    ]) {
        test(`starting again forgets the query being run, and the one behind it, on ${path} @phone`, async ({ page }) => {
            await open(page, `fr/${path}`);
            const free = await hold(page);
            await answer(page, sql);
            await expect(page.getByRole('button', { name: button })).toBeVisible();
            await answer(page, `${sql} -- encore`);
            const sent = [];
            page.on('request', r => { if (r.method() === 'POST') sent.push(r.url()); });
            await page.getByRole('button', { name: 'Réinitialiser' }).click();
            await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-disabled', 'false');
            free();
            await page.waitForTimeout(1500);
            const result = page.locator('main').getByText(shown, { exact: shown === 'premier' });
            await expect(result).toHaveCount(0);
            await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
            expect(sent).toEqual([]);
            // The next one runs as usual.
            await answer(page, sql);
            await expect(result.first()).toBeVisible();
        });
    }

    for (const [path, name, sql, said] of [
        ['defis/?defi=1', 'Soumettre', 'SELECT id, nom FROM academie ORDER BY nom', /^Bonne réponse\. Votre score : \d+ sur 100\.$/],
        ['apprendre-sql/', 'Vérifier ma réponse', 'SELECT code, nom FROM domaine', /Votre requête retourne les bons résultats/],
    ]) {
        test(`a success is announced and the button keeps the focus, on ${path}`, async ({ page }) => {
            await open(page, `fr/${path}`);
            await answer(page, 'SELECT 1');
            const button = page.getByRole('button', { name, exact: true });
            await expect(page.getByRole('alert').filter({ hasText: 'Votre résultat a 1 colonne' }).or(page.getByRole('alert').filter({ hasText: 'en a 1' }))).toBeVisible();
            const region = page.locator('main [role=status][data-verdict]');
            await expect(region).toBeAttached(); // there before its text, or nothing is read
            await expect(region).toHaveText('');
            await page.evaluate(text => window.monaco.editor.getEditors()[0].setValue(text), sql);
            const free = await hold(page);
            await button.focus();
            await page.keyboard.press('Enter');
            await expect(page.getByRole('button', { name: 'Vérification...' })).toBeFocused();
            free();
            await expect(region).toHaveText(said);
            await expect(button).toBeFocused();
        });
    }

    test('a very long word in a refusal does not widen the page', async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 740 });
        const word = 'W'.repeat(200);
        for (const [path, sql] of [['defis/?defi=1', `SELECT id, '${word}' FROM academie`], ['sql-lab/', `SELECT ${word}`], ['apprendre-sql/', `SELECT code, '${word}' FROM domaine`]]) {
            await open(page, `fr/${path}`);
            await answer(page, sql);
            await expect(page.getByRole('alert').filter({ hasText: /W{30}/ })).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
        }
    });
});

test.describe('challenges', () => {
    test('says why an answer is refused, without judging its speed', async ({ page }) => {
        await open(page, 'fr/defis/?defi=1');
        await answer(page, 'SELECT nom, id FROM academie ORDER BY nom');
        await expect(page.getByText("Vos colonnes ne sont pas dans l'ordre demandé : id, nom.")).toBeVisible();
        await expect(page.getByText('Analyse de votre requête')).toHaveCount(0);
        await expect(page.getByText('Votre score')).toHaveCount(0);
        await answer(page, 'SELECT id, nom FROM academie ORDER BY nom DESC');
        await expect(page.getByText('mais pas dans l\'ordre demandé. Relisez le tri de la question : il porte sur « nom ».')).toBeVisible();
        await answer(page, 'SELECT id, nom FROM academie ORDER BY nom');
        await expect(page.getByText('Résultat CORRECT')).toBeVisible();
        await expect(page.getByText('Analyse de votre requête')).toBeVisible();
    });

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
        const asked = [];
        page.on('dialog', d => { asked.push(d.message()); d.accept(); });
        await page.getByRole('button', { name: 'Effacer ma progression' }).click();
        await expect(page.getByText('Progression : 0/20 défis résolus')).toBeVisible();
        expect(asked).toEqual([expect.stringContaining('le texte de vos réponses')]);
        await page.getByRole('button', { name: /Lister les académies/ }).click();
        await expect.poll(() => page.evaluate(() => window.monaco?.editor.getEditors()[0]?.getValue()), { timeout: 20000 }).toMatch(/^-- Écrivez/);
        await page.getByRole('button', { name: /Retour/ }).click();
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
        // The year is the one of the diploma: the graduates are surveyed 18 and 30 months later.
        for (const [locale, text] of [['fr', 'Année du diplôme'], ['en', 'Graduation year']]) {
            await open(page, `${locale}/schema/`);
            await page.getByRole('button', { name: /^enquete/ }).press('Enter');
            await expect(page.locator('.schema-columns-list')).toContainText(text);
        }
    });

    test('the 2021-2022 project is not the 2026 application', async ({ page }) => {
        await open(page, 'fr/a-propos/');
        await expect(page.locator('.facts')).toContainText(/19\s603/);
        const history = page.locator('.card').filter({ hasText: 'Histoire du projet' });
        await expect(history).toContainText('Asma Dagmoune modélisent');
        await expect(history).toContainText("2026 : l'application actuelle");
    });
});
