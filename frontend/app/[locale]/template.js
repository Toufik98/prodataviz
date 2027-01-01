'use client';

import { Suspense, useEffect, useState } from 'react';
import PageError from '@/components/PageError';

let checked = false; // once per loaded document: later, error.js receives the failure

const scriptMissing = () => performance.getEntriesByType('resource')
    .some(({ name, responseStatus }) => name.includes('/_next/static/') && name.endsWith('.js') && responseStatus >= 400);

/** Next waits forever, without an error, for a script of the first load that the server does not have. */
export default function LocaleTemplate({ children }) {
    const [first] = useState(() => !checked);
    const [missing, setMissing] = useState(false);

    useEffect(() => {
        if (checked) return;
        const check = () => {
            checked = true;
            if (scriptMissing()) setMissing(true);
        };
        if (document.readyState === 'complete') {
            const timer = setTimeout(check);
            return () => clearTimeout(timer);
        }
        window.addEventListener('load', check, { once: true });
        return () => window.removeEventListener('load', check);
    }, []);

    if (missing) return <PageError missingFile />;
    // The boundary lets the check run while the page still waits for its script.
    return first ? <Suspense>{children}</Suspense> : children;
}
