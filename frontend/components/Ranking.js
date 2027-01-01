'use client';

import { useTranslations } from 'next-intl';
import { COLORS } from '@/lib/charts';
import { useFormats } from '@/lib/useFormats';
import Bars from './Bars';
import { ValuesTable } from './ChartCard';

/** One answer of /analytics/classement: its scope, its bars and its values. */
export default function Ranking({ data, title }) {
    const t = useTranslations('Ranking');
    const common = useTranslations('Common');
    const { indicator, number, situation, diploma } = useFormats();
    const { perimetre, indicateur, data: rows } = data;
    const show = value => indicator(indicateur, value);
    const oneDiscipline = Boolean(perimetre.discipline);

    return (
        <>
            <p className="chart-note">
                {oneDiscipline && rows.length > 0 && <strong>{rows[0].discipline}. </strong>}
                {t('scope', { year: perimetre.annee, situation: situation(perimetre.situation), diploma: diploma(perimetre.diplome) })}
                {' '}{t('excluded', { count: data.fragiles_exclues })}
                {rows.length < data.total && <> {t('out_of', { shown: rows.length, total: data.total })}</>}
                {data.ex_aequo_masques > 0 && <> {t('ties', { count: data.ex_aequo_masques })}</>}
            </p>
            {rows.length === 0 ? <p className="empty-note">{t('empty')}</p> : (
                <>
                    <Bars
                        title={title}
                        rows={rows.map(r => ({ texts: oneDiscipline ? [r.etablissement] : [r.etablissement, r.discipline], value: r.valeur, color: COLORS[0] }))}
                        format={show}
                        max={indicateur === 'salaire_net_median' ? undefined : 100}
                    />
                    <ValuesTable
                        caption={title}
                        columns={[
                            { label: common('rank'), num: true }, { label: common('university') }, { label: common('discipline') },
                            { label: common(`indicators.${indicateur}`), num: true }, { label: common('respondents'), num: true },
                        ]}
                        rows={rows.map(r => ({
                            key: `${r.id_etablissement} ${r.code_discipline}`,
                            cells: [r.rang, r.etablissement, r.discipline, show(r.valeur), number(r.nombre_reponses)],
                        }))}
                    />
                </>
            )}
        </>
    );
}
