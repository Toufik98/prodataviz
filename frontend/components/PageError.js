'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { RELOADED } from '@/lib/reloaded.mjs';
import { Loading } from './Status';

/** Without storage, nothing would stop a loop, and the work of the visitor is not kept. */
function canStore() {
    try {
        window.sessionStorage.setItem(`${RELOADED}?`, '1');
        window.sessionStorage.removeItem(`${RELOADED}?`);
        return true;
    } catch {
        return false;
    }
}

/**
 * Instead of a page that fails. `missingFile`: a file of the site is gone, because the page was opened before a delivery
 * and asks for one of the former version. Reloading brings the files of the new one: it is done once per tab, never in
 * a loop. Then, and for any other failure, the visitor decides.
 */
export default function PageError({ missingFile }) {
    const t = useTranslations('Common');
    const [kept] = useState(canStore);
    const [reloading] = useState(() => missingFile && kept && !window.sessionStorage.getItem(RELOADED));

    useEffect(() => {
        if (!reloading) return;
        window.sessionStorage.setItem(RELOADED, '1');
        window.location.reload();
    }, [reloading]);

    if (reloading) return <Loading />;
    return (
        <div className="card load-error" role="alert">
            <p><AlertTriangle size={18} aria-hidden="true" /> <span><strong>{t('page_error_title')}</strong> {t('page_error')} {kept && t('page_error_kept')}</span></p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
                <RotateCw size={16} aria-hidden="true" /> {t('reload')}
            </button>
        </div>
    );
}
