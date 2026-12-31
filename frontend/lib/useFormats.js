'use client';

import { useMemo } from 'react';
import { useFormatter, useTranslations } from 'next-intl';

/** Numbers and labels as the visitor's language writes them. A missing value is said, not replaced. */
export function useFormats() {
    const format = useFormatter();
    const t = useTranslations('Common');

    return useMemo(() => {
        const number = value => format.number(value, { maximumFractionDigits: 1 });
        const euro = value => format.number(value, { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 1 });
        const percent = value => format.number(value / 100, { style: 'percent', maximumFractionDigits: 1 });
        const indicator = (name, value) => (value == null ? '—' : (name === 'salaire_net_median' ? euro : percent)(value));

        /** [code, name] pairs, where a code that sums up the others says so. */
        const disciplines = (list = []) => list.map(({ code, nom, annees_total }) => {
            if (!annees_total.length) return [code, nom];
            return [code, annees_total.length > 5 ? t('total', { name: nom }) : t('total_in', { name: nom, years: annees_total.join(', ') })];
        });
        const reason = code => (t.has(`reasons.${code}`) ? t(`reasons.${code}`) : code);
        const situation = text => t(text.startsWith('18') ? 'months_18' : 'months_30');
        const diploma = text => t(text == null ? 'diploma_all' : text === 'MASTER ENS' ? 'diploma_ens' : 'diploma_lmd');

        return { number, euro, percent, indicator, disciplines, reason, situation, diploma };
    }, [format, t]);
}
