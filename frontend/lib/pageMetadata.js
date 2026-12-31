import { getTranslations } from 'next-intl/server';

/** The title and description of a page, from its own heading. */
export const pageMetadata = namespace => async ({ params }) => {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace });
    return { title: `ProDataViz — ${t('title')}`, description: t('subtitle') };
};
