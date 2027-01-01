/** The public address and its pages: what search engines and shared links are told. */
export const ROOT = 'https://tferhat.com/projects/prodataviz/';
export const LOCALES = ['fr', 'en'];
export const SOURCE = 'https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-insertion_professionnelle-master/';
/** The licence of the data, and the last update of the file the site uses. The code is under the MIT License. */
export const LICENCE = 'https://www.etalab.gouv.fr/wp-content/uploads/2017/04/ETALAB-Licence-Ouverte-v2.0.pdf';
export const UPDATED = '2023-10-30';

/** Each page, by the name of its texts. Filters, lessons and challenges are states of a page, not pages. */
export const PAGES = {
    Dashboard: '',
    Explorer: 'explorer/',
    Classements: 'classements/',
    Comparer: 'comparer/',
    SqlLearn: 'apprendre-sql/',
    SqlLab: 'sql-lab/',
    Defis: 'defis/',
    Schema: 'schema/',
    About: 'a-propos/',
};

export const address = (locale, path) => `${ROOT}${locale}/${path}`;
/** The same page in both languages, as Next writes its hreflang links and its sitemap. */
export const languages = path => Object.fromEntries(LOCALES.map(locale => [locale, address(locale, path)]));
/** Drawn by e2e/preview.mjs. */
export const preview = locale => `${ROOT}apercu-${locale}.png`;
