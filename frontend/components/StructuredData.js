import { getTranslations } from 'next-intl/server';
import { address, LICENCE, preview, SOURCE, UPDATED } from '@/lib/site.mjs';

/** What the site is, who made it and where its data comes from, in the words of the About page. */
export default async function StructuredData({ locale }) {
    const about = await getTranslations({ locale, namespace: 'About' });
    const t = await getTranslations({ locale, namespace: 'Share' });
    const data = {
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: 'ProDataViz',
        description: about('desc_project'),
        url: address(locale, ''),
        inLanguage: locale,
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Web',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'EUR' },
        image: preview(locale),
        author: {
            '@type': 'Person', '@id': 'https://tferhat.com/me/#toufik-ferhat', name: 'Toufik Ferhat',
            url: 'https://tferhat.com/me/', sameAs: 'https://github.com/Toufik98',
        },
        isBasedOn: [{
            '@type': 'Dataset',
            name: t('dataset'),
            description: about('desc_source'),
            url: SOURCE,
            license: LICENCE,
            dateModified: UPDATED,
            producer: { '@type': 'Organization', name: t('producer') },
        }],
    };
    return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}
