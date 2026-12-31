'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowDown, ArrowUp, Download, RotateCcw, Search } from 'lucide-react';
import SelectField from '@/components/Field';
import { LoadError, Loading } from '@/components/Status';
import { API_BASE } from '@/lib/api';
import { SITUATIONS, YEARS, apiQuery, universityNames } from '@/lib/survey.mjs';
import { useApi } from '@/lib/useApi';
import { useFormats } from '@/lib/useFormats';
import { pick, useQueryState } from '@/lib/useQueryState';

const LIMIT = 50;
const FILTERS = ['annee', 'discipline', 'domaine', 'etablissement', 'academie', 'situation', 'niveau', 'fragiles'];
const COLUMNS = [
    ['etablissement_nom', 'col_university'],
    ['discipline_nom', 'col_discipline'],
    ['annee', 'col_year'],
    ['situation', 'col_situation'],
    ['taux_insertion', 'col_insertion', true],
    ['salaire_net_median', 'col_salary', true],
    ['emplois_cadre', 'col_executive', true],
    ['emplois_stables', 'col_stable', true],
    ['nombre_reponses', 'col_responses', true],
];
const SORTABLE = COLUMNS.map(([key]) => key);

function Rows({ rows, names, sort, order, onSort, stale }) {
    const t = useTranslations('Explorer');
    const common = useTranslations('Common');
    const { euro, number, reason } = useFormats();
    const show = (row, key) => {
        if (key === 'etablissement_nom') return names[row.id_etablissement] || row[key];
        if (key === 'situation') return common(row[key].startsWith('18') ? 'short_18' : 'short_30');
        if (row[key] == null) return <span className="absent">—</span>;
        if (key === 'annee' || key === 'discipline_nom') return row[key];
        return key === 'salaire_net_median' ? euro(row[key]) : number(row[key]);
    };

    return (
        <div className={`data-table-wrapper ${stale ? 'stale' : ''}`} tabIndex={0} role="region" aria-label={t('table')} aria-busy={stale}>
            <table className="data-table compact">
                <caption className="sr-only">{t('table')}</caption>
                <thead>
                    <tr>
                        {COLUMNS.map(([key, label, num]) => (
                            <th key={key} scope="col" className={num ? 'num' : ''} aria-sort={sort === key ? (order === 'asc' ? 'ascending' : 'descending') : undefined}>
                                <button type="button" className="sort-btn" title={t('sort', { column: t(label) })} onClick={() => onSort(key)}>
                                    {t(label)}
                                    {sort === key && (order === 'asc' ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}
                                </button>
                            </th>
                        ))}
                        <th scope="col">{t('col_note')}</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map(row => (
                        <tr key={row.id}>
                            {COLUMNS.map(([key, , num]) => <td key={key} className={num ? 'num' : ''}>{show(row, key)}</td>)}
                            <td className="note-cell">
                                {row.remarque?.includes('fragile') && <span className="badge badge-warning">{t('fragile')}</span>}
                                {row.raison_absence && reason(row.raison_absence)}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export default function Explorer() {
    const t = useTranslations('Explorer');
    const common = useTranslations('Common');
    const { disciplines: named, number } = useFormats();
    const [params, update] = useQueryState();

    const disciplines = useApi('/api/disciplines');
    const domains = useApi('/api/domaines');
    const academies = useApi('/api/academies');
    const universities = useApi('/api/etablissements');
    const lists = [disciplines, domains, academies, universities];
    const failedLists = lists.filter(l => l.error);
    const names = useMemo(() => universityNames(universities.data || []), [universities.data]);

    const chosen = {
        annee: pick(params, 'annee', YEARS),
        discipline: params.get('discipline') || '',
        domaine: params.get('domaine') || '',
        etablissement: params.get('etablissement') || '',
        academie: params.get('academie') || '',
        situation: pick(params, 'situation', Object.keys(SITUATIONS)),
        niveau: pick(params, 'niveau', ['domaine'], 'detail'),
        fragiles: params.get('fragiles') === '1',
    };
    const sort = pick(params, 'tri', SORTABLE, 'annee');
    const order = pick(params, 'ordre', ['asc', 'desc'], 'desc');
    const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);

    const { fragiles, ...filters } = chosen;
    const query = apiQuery({ ...filters, situation: SITUATIONS[filters.situation], exclude_fragile: !fragiles, tri: sort, ordre: order });
    const answer = useApi(`/api/statistiques?${query}&limit=${LIMIT}&offset=${(page - 1) * LIMIT}`);
    const shown = answer.data ?? (answer.loading ? answer.previous : undefined);

    // A new choice starts again at the first page.
    const filter = changes => update({ ...changes, page: '' });
    const reset = () => update(Object.fromEntries([...FILTERS, 'page'].map(name => [name, ''])));
    const isFiltered = FILTERS.some(name => params.get(name));
    const sortBy = key => filter({ tri: key, ordre: sort === key ? (order === 'desc' ? 'asc' : 'desc') : (key.endsWith('_nom') ? 'asc' : 'desc') });
    const inAcademy = (universities.data || []).filter(u => !chosen.academie || u.id_academie === chosen.academie || u.id === chosen.etablissement);

    return (
        <>
            <div className="page-header">
                <h1><Search className="page-header-icon" /> {t('title')}</h1>
                <p>{t('subtitle')}</p>
            </div>

            <div className="filters glass-panel">
                <SelectField label={common('year')} value={chosen.annee} onChange={annee => filter({ annee })} options={[['', t('all_years')], ...YEARS.map(y => [y, y])]} />
                <SelectField
                    label={common('discipline')} value={chosen.discipline} onChange={discipline => filter({ discipline })}
                    options={[['', t('all_disciplines')], ...named(disciplines.data)]}
                />
                <SelectField
                    label={common('domain')} value={chosen.domaine} onChange={domaine => filter({ domaine })}
                    options={[['', t('all_domains')], ...(domains.data || []).map(d => [d.code, d.nom])]}
                />
                <SelectField
                    label={common('university')} value={chosen.etablissement} onChange={etablissement => filter({ etablissement })}
                    options={[['', t('all_universities')], ...inAcademy.map(u => [u.id, names[u.id]])]}
                />
                <SelectField
                    label={common('academy')} value={chosen.academie} onChange={academie => filter({ academie, etablissement: '' })}
                    options={[['', t('all_academies')], ...(academies.data || []).map(a => [a.id, a.nom])]}
                />
                <SelectField
                    label={common('situation')} value={chosen.situation} onChange={situation => filter({ situation })}
                    options={[['', t('all_situations')], ...Object.keys(SITUATIONS).map(m => [m, common(`months_${m}`)])]}
                />
                <SelectField
                    label={t('level')} value={chosen.discipline ? '' : chosen.niveau} disabled={Boolean(chosen.discipline)}
                    onChange={niveau => filter({ niveau: niveau === 'detail' ? '' : niveau })}
                    options={chosen.discipline ? [['', t('level_ignored')]] : [['detail', t('level_detail')], ['domaine', t('level_domaine')]]}
                />
                {failedLists.length > 0 && <LoadError error={failedLists[0].error} onRetry={() => failedLists.forEach(l => l.retry())} />}
            </div>

            <div className="table-tools">
                <p role="status">
                    {shown && !answer.loading ? (
                        <>
                            <strong>{t('count', { total: shown.total })}.</strong>{' '}
                            {fragiles ? t('included') : shown.fragiles_exclues > 0 && t('excluded', { count: shown.fragiles_exclues })}
                        </>
                    ) : answer.loading && common('loading')}
                </p>
                <label className="check">
                    <input type="checkbox" checked={fragiles} onChange={e => filter({ fragiles: e.target.checked ? '1' : '' })} />
                    {t('include_fragile')}
                </label>
                {isFiltered && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={reset}><RotateCcw size={16} aria-hidden="true" /> {t('reset')}</button>
                )}
                <a className="btn btn-secondary btn-sm" href={`${API_BASE}/api/statistiques/export.csv?${query}`} download>
                    <Download size={16} aria-hidden="true" /> {t('export')}
                </a>
            </div>

            {answer.error && <div className="card"><LoadError error={answer.error} onRetry={answer.retry} /></div>}
            {!shown && answer.loading && <Loading />}
            {shown && shown.data.length === 0 && (
                <div className="empty-state">
                    {shown.total === 0 ? t('empty') : (
                        <>
                            <p>{t('page_missing')}</p>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => update({ page: '' })}>{t('first_page')}</button>
                        </>
                    )}
                </div>
            )}
            {shown && shown.data.length > 0 && (
                <>
                    <Rows rows={shown.data} names={names} sort={sort} order={order} onSort={sortBy} stale={answer.loading} />
                    <nav className="pager" aria-label={t('table')}>
                        <span>
                            {!answer.loading && t('page_info', { start: number((page - 1) * LIMIT + 1), end: number((page - 1) * LIMIT + shown.data.length), total: number(shown.total) })}
                        </span>
                        <div>
                            <button type="button" className="btn btn-secondary btn-sm" disabled={page === 1} onClick={() => update({ page: page > 2 ? page - 1 : '' })}>← {t('prev')}</button>
                            <button type="button" className="btn btn-secondary btn-sm" disabled={page * LIMIT >= shown.total} onClick={() => update({ page: page + 1 })}>{t('next')} →</button>
                        </div>
                    </nav>
                </>
            )}
        </>
    );
}
