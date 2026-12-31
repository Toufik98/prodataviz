'use client';

import { useMemo, useState } from 'react';
import { Bar, Radar } from 'react-chartjs-2';
import { useTranslations } from 'next-intl';
import { Banknote, Scale, X } from 'lucide-react';
import ChartCard from '@/components/ChartCard';
import SelectField from '@/components/Field';
import { LoadError, Loading } from '@/components/Status';
import { COMPARE_COLORS, LEGEND, TOOLTIP, barOptions, shorten } from '@/lib/charts';
import { DIPLOMAS, PERCENTAGES, SITUATIONS, YEARS, apiQuery, comparisonSeries, universityNames } from '@/lib/survey';
import { useApi } from '@/lib/useApi';
import { useFormats } from '@/lib/useFormats';
import { pick, useQueryState } from '@/lib/useQueryState';

const MAX = 5;
const NATIONAL_COLOR = '#94a3b8';
const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function Picker({ universities, names, selected, onChange }) {
    const t = useTranslations('Comparer');
    const [search, setSearch] = useState('');
    const found = universities.filter(u => plain(`${u.nom} ${u.academie_nom}`).includes(plain(search.trim())));
    const toggle = id => onChange(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]);

    return (
        <>
            <input
                type="search"
                className="text-input"
                aria-label={t('search_placeholder')}
                placeholder={t('search_placeholder')}
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{ width: '100%', marginBottom: 16 }}
            />
            <div className="picker-list" role="group" aria-label={t('select_title')}>
                {found.length === 0 && <p className="empty-note">{t('no_match')}</p>}
                {found.map(u => (
                    <label key={u.id} className={`picker-item ${selected.includes(u.id) ? 'selected' : ''}`}>
                        <input
                            type="checkbox"
                            checked={selected.includes(u.id)}
                            disabled={!selected.includes(u.id) && selected.length >= MAX}
                            onChange={() => toggle(u.id)}
                        />
                        <span>{names[u.id]}</span>
                        <span className="picker-academy">{u.academie_nom}</span>
                    </label>
                ))}
            </div>
        </>
    );
}

function Charts({ result, names }) {
    const t = useTranslations('Comparer');
    const common = useTranslations('Common');
    const { euro, percent } = useFormats();
    const { data: rows, national } = result;
    const { percentages, salaries } = comparisonSeries(rows);
    const bars = [...rows.map((row, i) => [names[row.id] || row.etablissement || row.id, salaries[i], COMPARE_COLORS[i]])];
    if (national) bars.push([t('national'), national.salaire_net_median ?? null, NATIONAL_COLOR]);

    return (
        <div className="grid-2" style={{ marginBottom: 32 }}>
            <ChartCard icon={<Scale size={20} />} title={t('chart_radar')}>
                {() => (percentages.length === 0 ? <p className="empty-note">{t('nothing')}</p> : (
                    <>
                        <div className="radar">
                            <Radar
                                aria-label={t('chart_radar')}
                                data={{
                                    labels: PERCENTAGES.map(name => common(`indicators.${name}`).split(' ')), // a word per line
                                    datasets: [
                                        ...percentages.map(({ id, index, values }) => ({
                                            label: names[id],
                                            data: values,
                                            spanGaps: false,
                                            borderColor: COMPARE_COLORS[index],
                                            backgroundColor: `${COMPARE_COLORS[index]}30`,
                                            pointBackgroundColor: COMPARE_COLORS[index],
                                            pointBorderColor: '#fff',
                                        })),
                                        ...(national ? [{
                                            label: t('national'),
                                            data: PERCENTAGES.map(name => national[name] ?? null),
                                            spanGaps: false,
                                            fill: false,
                                            borderColor: NATIONAL_COLOR,
                                            borderDash: [5, 5],
                                            pointBackgroundColor: NATIONAL_COLOR,
                                        }] : []),
                                    ],
                                }}
                                options={{
                                    responsive: true,
                                    maintainAspectRatio: false,
                                    scales: {
                                        r: {
                                            min: 0,
                                            max: 100,
                                            ticks: { color: '#94a3b8', backdropColor: 'transparent', stepSize: 25 },
                                            grid: { color: 'rgba(255,255,255,0.1)' },
                                            pointLabels: { color: '#e2e8f0', font: { size: 12, family: 'Inter' } },
                                            angleLines: { color: 'rgba(255,255,255,0.1)' },
                                        },
                                    },
                                    plugins: {
                                        legend: { ...LEGEND, position: 'bottom' },
                                        tooltip: { ...TOOLTIP, callbacks: { label: c => `${c.dataset.label} : ${percent(c.raw)}` } },
                                    },
                                }}
                            />
                        </div>
                        <p className="chart-note">{t('chart_radar_note')} {t('axis_missing')}</p>
                    </>
                ))}
            </ChartCard>

            <ChartCard icon={<Banknote size={20} />} title={t('chart_salary')}>
                {() => (bars.every(([, value]) => value === null) ? <p className="empty-note">{t('nothing')}</p> : (
                    <>
                        <div style={{ height: 50 + bars.length * 52 }}>
                            <Bar
                                aria-label={t('chart_salary')}
                                data={{
                                    labels: bars.map(([name, value]) => (value === null ? [shorten(name), common('not_published')] : shorten(name))),
                                    datasets: [{
                                        label: common('indicators.salaire_net_median'),
                                        data: bars.map(([, value]) => value),
                                        backgroundColor: bars.map(([, , color]) => color),
                                        borderRadius: 8,
                                        maxBarThickness: 32,
                                    }],
                                }}
                                options={barOptions({ format: euro })}
                            />
                        </div>
                        <p className="chart-note">{t('axis_missing')}</p>
                    </>
                ))}
            </ChartCard>
        </div>
    );
}

function Table({ result, names }) {
    const t = useTranslations('Comparer');
    const common = useTranslations('Common');
    const { indicator, number, reason } = useFormats();
    const columns = ['taux_insertion', 'salaire_net_median', ...PERCENTAGES.slice(1)];
    const { data: rows, national, nature, disciplines_communes: shared } = result;

    return (
        <div className="data-table-wrapper" tabIndex={0} role="region" aria-label={t('table')}>
            <table className="data-table compact">
                <caption className="sr-only">{t('table')}</caption>
                <thead>
                    <tr>
                        <th scope="col">{common('university')}</th>
                        {columns.map(name => <th key={name} scope="col" className="num">{common(`indicators.${name}`)}</th>)}
                        <th scope="col" className="num">{common('respondents')}</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map(row => (
                        <tr key={row.id} data-university={row.id}>
                            <th scope="row">
                                {names[row.id] || row.etablissement || row.id}
                                {row.fragile && <span className="row-note">{t('fragile')}</span>}
                            </th>
                            {row.raison ? (
                                <td colSpan={columns.length} className="absent">{reason(row.raison)}</td>
                            ) : columns.map(name => (
                                <td key={name} className={row[name] == null ? 'absent num' : 'num'}>
                                    {row[name] == null ? (
                                        <>{common('not_published')}{row.raisons?.[name] && row.raisons[name] !== 'non_publie' && <span className="row-note">{reason(row.raisons[name])}</span>}</>
                                    ) : indicator(name, row[name])}
                                </td>
                            ))}
                            <td className="num">{row.nombre_reponses == null ? '—' : number(row.nombre_reponses)}</td>
                        </tr>
                    ))}
                    {national && (
                        <tr className="summary-row">
                            <th scope="row">{t('national')}</th>
                            {columns.map(name => <td key={name} className="num">{national[name] == null ? common('not_published') : indicator(name, national[name])}</td>)}
                            <td className="num">{national.nombre_reponses == null ? '—' : number(national.nombre_reponses)}</td>
                        </tr>
                    )}
                    {nature === 'moyenne_simple' && (
                        <tr className="summary-row">
                            <th scope="row">{t('common_count')}</th>
                            {columns.map(name => <td key={name} className="num">{shared[name]?.length ?? 0}</td>)}
                            <td />
                        </tr>
                    )}
                </tbody>
            </table>
        </div>
    );
}

export default function Comparer() {
    const t = useTranslations('Comparer');
    const common = useTranslations('Common');
    const { disciplines: named, situation, diploma } = useFormats();
    const [params, update] = useQueryState();
    const universities = useApi('/api/etablissements');
    const disciplines = useApi('/api/disciplines');
    const names = useMemo(() => universityNames(universities.data || []), [universities.data]);

    const selected = [...new Set((params.get('ids') || '').split(',').filter(Boolean))].slice(0, MAX);
    const select = ids => update({ ids: ids.join(',') });
    const year = pick(params, 'annee', YEARS, YEARS[0]);
    const months = pick(params, 'situation', Object.keys(SITUATIONS), '30');
    const discipline = params.get('discipline') || '';
    // Without a choice, the API takes the degree that goes with the discipline, and says which.
    const chosenDiploma = pick(params, 'diplome', Object.keys(DIPLOMAS));

    const comparison = useApi(selected.length < 2 ? null : `/api/analytics/comparaison?${apiQuery({
        ids: selected, annee: year, situation: SITUATIONS[months], discipline, diplome: DIPLOMAS[chosenDiploma],
    })}`);
    const scope = comparison.data?.perimetre;
    const shownDiploma = chosenDiploma || (scope?.diplome === DIPLOMAS.ens ? 'ens' : 'lmd');
    const disciplineOptions = named(disciplines.data);

    return (
        <>
            <div className="page-header">
                <h1><Scale className="page-header-icon" /> {t('title')}</h1>
                <p>{t('subtitle')}</p>
            </div>

            <div className="filters glass-panel">
                <SelectField label={common('year')} value={year} onChange={annee => update({ annee })} options={YEARS.map(y => [y, y])} />
                <SelectField
                    label={common('situation')} value={months} onChange={m => update({ situation: m })}
                    options={Object.keys(SITUATIONS).map(m => [m, common(`months_${m}`)])}
                />
                <SelectField
                    label={common('discipline')} value={discipline} onChange={code => update({ discipline: code, diplome: '' })}
                    options={[['', common('all_disciplines')], ...disciplineOptions]}
                />
                <SelectField
                    label={common('diploma')} value={shownDiploma} onChange={diplome => update({ diplome })}
                    options={Object.keys(DIPLOMAS).map(d => [d, common(`diploma_${d}`)])}
                />
                {disciplines.error && <LoadError error={disciplines.error} onRetry={disciplines.retry} />}
            </div>

            <section className="card" style={{ marginBottom: 32 }}>
                <h2 className="picker-title">{t('select_title')} <span aria-live="polite">{t('selected', { count: selected.length })}</span></h2>
                {selected.length > 0 && (
                    <div className="chips">
                        {selected.map(id => (
                            <button key={id} type="button" className="chip" aria-label={t('remove', { name: names[id] || id })} onClick={() => select(selected.filter(x => x !== id))}>
                                {names[id] || id} <X size={14} aria-hidden="true" />
                            </button>
                        ))}
                    </div>
                )}
                {universities.loading && <Loading />}
                {universities.error && <LoadError error={universities.error} onRetry={universities.retry} />}
                {universities.data && <Picker universities={universities.data} names={names} selected={selected} onChange={select} />}
            </section>

            {selected.length < 2 && <p className="empty-note" role="status">{t('choose')}</p>}
            {comparison.loading && <Loading />}
            {comparison.error && <div className="card"><LoadError error={comparison.error} onRetry={comparison.retry} /></div>}
            {comparison.data && (
                <>
                    <p className="scope" role="status">
                        <strong>
                            {[scope.annee, situation(scope.situation), diploma(scope.diplome),
                                scope.discipline ? (Object.fromEntries(disciplineOptions)[scope.discipline] || scope.discipline) : common('all_disciplines'),
                            ].join(' · ')}
                        </strong>
                        {' '}{t(comparison.data.nature === 'publiee' ? 'published' : 'simple_mean')}
                    </p>
                    <Charts result={comparison.data} names={names} />
                    <Table result={comparison.data} names={names} />
                </>
            )}
        </>
    );
}
