/** The choices of the survey. The data is frozen: 2010 to 2020. */
export const YEARS = ['2020', '2019', '2018', '2017', '2016', '2015', '2014', '2013', '2012', '2011', '2010'];

/** Short values in our addresses, full ones in the database. */
export const SITUATIONS = { 18: '18 mois après le diplôme', 30: '30 mois après le diplôme' };
export const DIPLOMAS = { lmd: 'MASTER LMD', ens: 'MASTER ENS' };

export const PERCENTAGES = ['taux_insertion', 'emplois_cadre', 'emplois_stables', 'emplois_temps_plein', 'emplois_hors_region'];

export function apiQuery(values) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(values)) {
        for (const item of [value].flat()) {
            if (item !== '' && item != null) params.append(name, item);
        }
    }
    return params.toString();
}

/** Five names exist twice, before and after a change of status: the years tell them apart. */
export function universityNames(universities) {
    const count = {};
    for (const { nom } of universities) count[nom] = (count[nom] || 0) + 1;
    return Object.fromEntries(universities.map(({ id, nom, premiere_annee, derniere_annee }) => {
        const years = premiere_annee === derniere_annee ? premiere_annee : `${premiere_annee}–${derniere_annee}`;
        return [id, count[nom] > 1 ? `${nom} (${years})` : nom];
    }));
}

/** A name on lines of `max` letters, cut between words or after a hyphen, never shortened. */
export function wrapLabel(text, max) {
    const lines = [];
    for (const piece of text.match(/ ?(?:[^ -]+-?|-)/g) || []) {
        if (lines.length && (lines.at(-1) + piece).length <= max) lines[lines.length - 1] += piece;
        else lines.push(piece.trimStart());
    }
    return lines;
}

/** The first comparison shown: the three universities with the most respondents in 2020, 30 months after the degree. */
export const FIRST_CHOICE = ['0597065J', '0134009M', '0673021V'];

/**
 * What the comparison charts draw. A missing value stays null: a hole, never a zero.
 * A university without any percentage has no polygon at all.
 */
export function comparisonSeries(rows) {
    return {
        percentages: rows
            .map((row, index) => ({ id: row.id, index, values: PERCENTAGES.map(name => row[name] ?? null) }))
            .filter(series => series.values.some(value => value !== null)),
        salaries: rows.map(row => row.salaire_net_median ?? null),
    };
}
