'use client';

import { Line } from 'react-chartjs-2';
import { useTranslations } from 'next-intl';
import { BarChart3, TrendingUp, Building2, MapPin, GraduationCap, Trophy, BookOpen } from 'lucide-react';
import ChartCard, { ValuesTable } from '@/components/ChartCard';
import Ranking from '@/components/Ranking';
import { LoadError, Loading } from '@/components/Status';
import { COLORS, GRID, LEGEND, TOOLTIP } from '@/lib/charts';
import { useApi } from '@/lib/useApi';
import { useFormats } from '@/lib/useFormats';

function Kpis() {
    const t = useTranslations('Dashboard');
    const { number } = useFormats();
    const schema = useApi('/api/sql/schema');
    const domains = useApi('/api/domaines');
    const failed = [schema, domains].filter(r => r.error);

    if (failed.length) {
        return <div className="card" style={{ marginBottom: 48 }}><LoadError error={failed[0].error} onRetry={() => failed.forEach(r => r.retry())} /></div>;
    }
    if (!schema.data || !domains.data) return <Loading label={t('loading')} />;

    const cards = [
        ['observations', TrendingUp, schema.data.statistique.row_count],
        ['universities', Building2, schema.data.etablissement.row_count],
        ['academies', MapPin, schema.data.academie.row_count],
        // Totals such as "all sciences" are not disciplines of their own.
        ['disciplines', GraduationCap, domains.data.reduce((sum, d) => sum + d.nb_details, 0)],
    ];
    return (
        <div className="kpi-grid">
            {cards.map(([name, Icon, value]) => (
                <div className="kpi-card" key={name}>
                    <div className="kpi-icon"><Icon size={32} /></div>
                    <div className="kpi-label">{t(`kpi_${name}`)}</div>
                    <div className="kpi-value">{number(value)}</div>
                    <div className="card-subtitle">{t(`kpi_${name}_desc`, { count: domains.data.length })}</div>
                </div>
            ))}
        </div>
    );
}

function Evolution({ points }) {
    const t = useTranslations('Dashboard');
    const common = useTranslations('Common');
    const { euro, reason } = useFormats();
    const line = (label, values, style) => ({ label, data: values, cubicInterpolationMode: 'monotone', spanGaps: false, pointRadius: 5, ...style });

    return (
        <>
            <div style={{ height: 300 }}>
                <Line
                    aria-label={t('chart_evolution')}
                    data={{
                        labels: points.map(p => p.annee),
                        datasets: [
                            line(t('national'), points.map(p => p.valeur), {
                                borderColor: '#6366f1', backgroundColor: 'rgba(99, 102, 241, 0.15)', fill: true,
                                pointBackgroundColor: '#6366f1', pointBorderColor: '#ffffff', pointBorderWidth: 2,
                            }),
                            line(t('simple_mean'), points.map(p => p.moyenne_simple), {
                                borderColor: '#f59e0b', backgroundColor: '#f59e0b', borderDash: [6, 5], pointRadius: 3,
                            }),
                        ],
                    }}
                    options={{
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                            legend: LEGEND,
                            tooltip: {
                                ...TOOLTIP,
                                callbacks: {
                                    label: c => `${c.dataset.label} : ${euro(c.parsed.y)}`,
                                    afterLabel: c => (c.datasetIndex === 1
                                        ? t('coverage_value', { count: points[c.dataIndex].nb_valeurs, total: points[c.dataIndex].nb_universites })
                                        : undefined),
                                },
                            },
                        },
                        scales: {
                            x: { ticks: { color: '#94a3b8' }, grid: GRID },
                            y: { ticks: { color: '#94a3b8', callback: v => euro(v) }, grid: GRID },
                        },
                    }}
                />
            </div>
            <p className="chart-note" style={{ marginTop: 16 }}>{t('evolution_note')}</p>
            <ValuesTable
                caption={t('chart_evolution')}
                columns={[
                    { label: common('year') }, { label: t('national'), num: true },
                    { label: t('simple_mean'), num: true }, { label: t('coverage') },
                ]}
                rows={points.map(p => ({
                    key: p.annee,
                    cells: [
                        p.annee,
                        p.valeur == null ? reason(p.raison) : euro(p.valeur),
                        p.moyenne_simple == null ? '—' : euro(p.moyenne_simple),
                        t('coverage_value', { count: p.nb_valeurs, total: p.nb_universites })
                            + (p.nb_fragiles ? `, ${t('fragile_values', { count: p.nb_fragiles })}` : ''),
                    ],
                }))}
            />
        </>
    );
}

export default function DashboardClient() {
    const t = useTranslations('Dashboard');
    const evolution = useApi('/api/analytics/evolution?indicateur=salaire_net_median&discipline=disc16');
    const top = useApi('/api/analytics/classement?indicateur=salaire_net_median&limit=10');
    const domains = useApi('/api/domaines');

    return (
        <>
            <div className="page-header">
                <h1><BarChart3 className="page-header-icon" /> {t('title')}</h1>
                <p>{t('subtitle')}</p>
            </div>

            <Kpis />

            <div className="grid-2" style={{ marginBottom: 32 }}>
                <ChartCard icon={<TrendingUp size={20} />} title={t('chart_evolution')} request={evolution}>
                    {points => <Evolution points={points} />}
                </ChartCard>
                <ChartCard icon={<Trophy size={20} />} title={t('chart_top_salaries')} request={top}>
                    {data => <Ranking data={data} title={t('chart_top_salaries')} />}
                </ChartCard>
            </div>

            <ChartCard icon={<BookOpen size={20} />} title={t('chart_domains')} request={domains}>
                {list => (
                    <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                        {list.map((d, i) => (
                            <div key={d.code} className="domain-tile" style={{ borderLeftColor: COLORS[i % COLORS.length] }}>
                                <div className="domain-code">{d.code}</div>
                                <div className="domain-name">{d.nom}</div>
                                <div className="domain-count">{t('d_disciplines', { count: d.nb_details })}</div>
                            </div>
                        ))}
                    </div>
                )}
            </ChartCard>
        </>
    );
}
