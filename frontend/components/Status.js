'use client';

import { AlertTriangle, RotateCw } from 'lucide-react';
import { useTranslations } from 'next-intl';

export function Loading({ label }) {
    const t = useTranslations('Common');
    return <div className="loading" role="status"><div className="spinner" /> {label || t('loading')}</div>;
}

/** The sentence to show for a failed call. */
export function useErrorText() {
    const t = useTranslations('Common');
    return (error) => error.detail || t(`error_${['timeout', 'network'].includes(error.kind) ? error.kind : 'http'}`);
}

export function LoadError({ error, onRetry }) {
    const t = useTranslations('Common');
    const text = useErrorText();
    return (
        <div className="load-error" role="alert">
            <p><AlertTriangle size={18} aria-hidden="true" /> <span><strong>{t('error_title')}</strong> {text(error)}</span></p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
                <RotateCw size={16} aria-hidden="true" /> {t('retry')}
            </button>
        </div>
    );
}
