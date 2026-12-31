'use client';

import { useTranslations } from 'next-intl';
import { Trophy, Banknote, TrendingUp } from 'lucide-react';
import ChartCard from '@/components/ChartCard';
import SelectField from '@/components/Field';
import Ranking from '@/components/Ranking';
import { LoadError } from '@/components/Status';
import { SITUATIONS, YEARS, apiQuery } from '@/lib/survey.mjs';
import { useApi } from '@/lib/useApi';
import { useFormats } from '@/lib/useFormats';
import { pick, useQueryState } from '@/lib/useQueryState';

const CHARTS = [
    ['chart_salary', 'salaire_net_median', Banknote],
    ['chart_insertion', 'taux_insertion', TrendingUp],
];

function RankingCard({ title, indicator, Icon, scope }) {
    const t = useTranslations('Classements');
    const { indicator: show, number } = useFormats();
    const ranking = useApi(`/api/analytics/classement?${apiQuery({ indicateur: indicator, limit: 15, ...scope })}`);

    return (
        <ChartCard icon={<Icon size={20} />} title={title} request={ranking}>
            {data => (
                <>
                    {scope.discipline && (
                        <p className="national-value">
                            {data.national?.valeur != null
                                ? t('national', { value: show(indicator, data.national.valeur), count: number(data.national.nombre_reponses) })
                                : t('national_missing')}
                        </p>
                    )}
                    <Ranking data={data} title={title} />
                </>
            )}
        </ChartCard>
    );
}

export default function Classements() {
    const t = useTranslations('Classements');
    const common = useTranslations('Common');
    const { disciplines: named } = useFormats();
    const [params, update] = useQueryState();
    const disciplines = useApi('/api/disciplines');

    const year = pick(params, 'annee', YEARS, YEARS[0]);
    const months = pick(params, 'situation', Object.keys(SITUATIONS), '30');
    const discipline = params.get('discipline') || '';
    const scope = { annee: year, situation: SITUATIONS[months], discipline };

    return (
        <>
            <div className="page-header">
                <h1><Trophy className="page-header-icon" /> {t('title')}</h1>
                <p>{t('subtitle')}</p>
            </div>

            <div className="filters glass-panel">
                <SelectField label={common('year')} value={year} onChange={annee => update({ annee })} options={YEARS.map(y => [y, y])} />
                <SelectField
                    label={common('situation')} value={months} onChange={situation => update({ situation })}
                    options={Object.keys(SITUATIONS).map(m => [m, common(`months_${m}`)])}
                />
                <SelectField
                    label={common('discipline')} value={discipline} onChange={code => update({ discipline: code })}
                    options={[['', common('all_disciplines')], ...named(disciplines.data)]}
                />
                {disciplines.error && <LoadError error={disciplines.error} onRetry={disciplines.retry} />}
            </div>

            <div className="grid-2">
                {CHARTS.map(([title, indicator, Icon]) => (
                    <RankingCard key={indicator} title={t(title)} indicator={indicator} Icon={Icon} scope={scope} />
                ))}
            </div>
        </>
    );
}
