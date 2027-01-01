'use client';

import PageError from '@/components/PageError';

export default function LocaleError({ error }) {
    return <PageError missingFile={error?.name === 'ChunkLoadError'} />;
}
