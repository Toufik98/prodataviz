'use client';

import { useTranslations } from 'next-intl';
import { Info, BarChart3, BookOpen, Wrench, Zap, Palette, Database, FolderOpen, Users } from 'lucide-react';
import { LoadError, Loading } from '@/components/Status';
import { API_BASE } from '@/lib/api';
import { LICENCE, SOURCE } from '@/lib/site.mjs';
import { YEARS } from '@/lib/survey.mjs';
import { useApi } from '@/lib/useApi';
import { useFormats } from '@/lib/useFormats';

function Volumes() {
    const t = useTranslations('About');
    const { number } = useFormats();
    const schema = useApi('/api/sql/schema');
    const domains = useApi('/api/domaines');
    const failed = [schema, domains].filter(r => r.error);

    if (failed.length) return <LoadError error={failed[0].error} onRetry={() => failed.forEach(r => r.retry())} />;
    if (!schema.data || !domains.data) return <Loading />;

    const university = schema.data.statistique.row_count;
    const national = schema.data.donnees_nationales.row_count;
    const facts = [
        [t('kpi_period'), `${YEARS.at(-1)} – ${YEARS[0]}`],
        [t('kpi_records'), number(university + national), t('kpi_records_desc', { university: number(university), national: number(national) })],
        [t('kpi_universities'), number(schema.data.etablissement.row_count)],
        [t('kpi_disciplines'), number(domains.data.reduce((sum, d) => sum + d.nb_details, 0)), t('kpi_disciplines_desc')],
    ];
    return (
        <dl className="facts">
            {facts.map(([label, value, note]) => (
                <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}{note && <small>{note}</small>}</dd>
                </div>
            ))}
        </dl>
    );
}

export default function APropos() {
    const t = useTranslations('About');
    const stack = [
        [Zap, t('stack_api'), 'FastAPI, SQLAlchemy'],
        [Palette, t('stack_site'), 'Next.js 16, Chart.js, Monaco Editor'],
        [Database, t('stack_data'), t('stack_data_value')],
    ];

    return (
        <>
            <div className="page-header">
                <h1><Info className="page-header-icon" /> {t('title')}</h1>
                <p>{t('subtitle')}</p>
            </div>

            <div className="grid-2">
                <div className="card">
                    <h2 className="about-title"><BarChart3 size={24} aria-hidden="true" /> {t('card_project')}</h2>
                    <p className="about-text">{t('desc_project')}</p>
                    <div className="about-box">
                        <h3><Wrench size={18} aria-hidden="true" /> {t('tech_stack')}</h3>
                        <ul>
                            {stack.map(([Icon, label, value]) => (
                                <li key={label}><Icon size={16} aria-hidden="true" /> <span><strong>{label}</strong> : {value}</span></li>
                            ))}
                            <li><BookOpen size={16} aria-hidden="true" /> <a href={`${API_BASE}/api/docs`}>{t('api_docs')}</a></li>
                        </ul>
                    </div>
                </div>

                <div className="card">
                    <h2 className="about-title"><FolderOpen size={24} aria-hidden="true" /> {t('card_source')}</h2>
                    <p className="about-text">{t('desc_source')}</p>
                    <p className="about-text">{t.rich('source_credit', {
                        dataset: text => <a href={SOURCE}>{text}</a>,
                        licence: text => <a href={LICENCE}>{text}</a>,
                    })}</p>
                    <Volumes />
                </div>
            </div>

            <div className="card" style={{ marginTop: 24 }}>
                <h2 className="about-title"><Users size={24} aria-hidden="true" /> {t('card_history')}</h2>
                <div className="grid-2">
                    {['2021', '2026'].map(year => (
                        <div key={year}>
                            <h3 className="history-title">{t(`history_${year}_title`)}</h3>
                            <p className="about-text">{t(`history_${year}`)}</p>
                        </div>
                    ))}
                </div>
            </div>
        </>
    );
}
