import { getTranslations } from 'next-intl/server';
import { address, languages, PAGES, preview } from './site.mjs';

const OG_LOCALES = { fr: 'fr_FR', en: 'en_GB' };

/** The title and description of a page, from its own heading, and its address in both languages. */
export const pageMetadata = namespace => async ({ params }) => {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace });
    const share = await getTranslations({ locale, namespace: 'Share' });
    const [title, description, path] = [`ProDataViz — ${t('title')}`, t('subtitle'), PAGES[namespace]];
    const url = address(locale, path);
    return {
        title,
        description,
        alternates: { canonical: url, languages: languages(path) },
        openGraph: {
            type: 'website', siteName: 'ProDataViz', title, description, url,
            locale: OG_LOCALES[locale], alternateLocale: OG_LOCALES[locale === 'fr' ? 'en' : 'fr'],
            images: [{ url: preview(locale), width: 1200, height: 630, alt: share('preview_alt') }],
        },
        twitter: { card: 'summary_large_image' },
    };
};
