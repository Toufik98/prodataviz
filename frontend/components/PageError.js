'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Loading } from './Status';

const MARK = 'prodataviz:reloaded';

function canReload() {
    try {
        if (window.sessionStorage.getItem(MARK)) return false;
        window.sessionStorage.setItem(`${MARK}?`, '1'); // without storage, nothing would stop a loop
        window.sessionStorage.removeItem(`${MARK}?`);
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
    const [reloading] = useState(() => missingFile && canReload());

    useEffect(() => {
        if (!reloading) return;
        window.sessionStorage.setItem(MARK, '1');
        window.location.reload();
    }, [reloading]);

    if (reloading) return <Loading />;
    return (
        <div className="card load-error" role="alert">
            <p><AlertTriangle size={18} aria-hidden="true" /> <span><strong>{t('page_error_title')}</strong> {t('page_error')}</span></p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
                <RotateCw size={16} aria-hidden="true" /> {t('reload')}
            </button>
        </div>
    );
}
