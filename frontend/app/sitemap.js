import { address, languages, LOCALES, PAGES } from '@/lib/site.mjs';

/** One entry per page and language. Nothing for the filters, which are only states of a page. */
export default function sitemap() {
    return Object.values(PAGES).flatMap(path =>
        LOCALES.map(locale => ({ url: address(locale, path), alternates: { languages: languages(path) } })));
}
