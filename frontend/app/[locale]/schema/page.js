'use client';

import { useState } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import {
    Database, Table2, Key, Link2, ArrowRight, Layers,
    Hash, Calendar, BarChart3, Users, Globe, GraduationCap,
    ChevronDown, ChevronRight, Info, Zap,
} from 'lucide-react';
import { LoadError, Loading } from '@/components/Status';
import { useApi } from '@/lib/useApi';
import { useFormats } from '@/lib/useFormats';

/* ============================================================
   What each table is for. Columns, keys, volumes and indexes
   are read from the database.
   ============================================================ */
const TABLES = {
    academie: {
        icon: <Globe size={18} />, color: '#6366f1', type: 'dimension', x: 60, y: 30,
        fr: "Les académies françaises, métropole et outre-mer.",
        en: 'French education authorities, mainland and overseas.',
    },
    enquete: {
        icon: <Calendar size={18} />, color: '#10b981', type: 'dimension', x: 290, y: 30,
        fr: "Une enquête est une année, une situation (18 ou 30 mois après le diplôme) et un diplôme.",
        en: 'A survey is a year, a situation (18 or 30 months after graduation) and a degree.',
    },
    domaine: {
        icon: <Layers size={18} />, color: '#ec4899', type: 'dimension', x: 520, y: 30,
        fr: 'Les grands domaines de formation : DEG, LLA, SHS, STS et MEEF.',
        en: 'The main fields of study: DEG, LLA, SHS, STS and MEEF.',
    },
    etablissement: {
        icon: <GraduationCap size={18} />, color: '#8b5cf6', type: 'dimension', x: 60, y: 200,
        fr: "Les universités. Cinq noms y figurent deux fois, avant et après un changement de statut.",
        en: 'Universities. Five names appear twice, before and after a change of status.',
    },
    discipline: {
        icon: <Table2 size={18} />, color: '#f59e0b', type: 'dimension', x: 520, y: 200,
        fr: "Les disciplines, et les ensembles qui en additionnent plusieurs (voir est_total).",
        en: 'Disciplines, and the groups that add several of them up (see est_total).',
    },
    statistique: {
        icon: <BarChart3 size={18} />, color: '#ef4444', type: 'fact', x: 220, y: 380,
        fr: "Une ligne par université, discipline et enquête. Une case vide est une valeur non publiée.",
        en: 'One row per university, discipline and survey. An empty cell is an unpublished value.',
    },
    donnees_nationales: {
        icon: <Users size={18} />, color: '#06b6d4', type: 'fact', x: 520, y: 380,
        fr: "Les valeurs nationales publiées par le ministère, gardées à part des universités.",
        en: 'National values published by the ministry, kept apart from universities.',
    },
};

const COLUMNS = {
    'academie.id': { fr: 'Code (ex. : A01)', en: 'Code (e.g. A01)' },
    'domaine.code': { fr: 'DEG, LLA, SHS, STS ou MEEF', en: 'DEG, LLA, SHS, STS or MEEF' },
    'discipline.code': { fr: 'Code (ex. : disc16)', en: 'Code (e.g. disc16)' },
    'etablissement.id': { fr: 'Numéro UAI (ex. : 0751717J)', en: 'UAI number (e.g. 0751717J)' },
    annee: { fr: 'Année du diplôme, 2010 à 2020', en: 'Graduation year, 2010 to 2020' },
    situation: { fr: '18 ou 30 mois après le diplôme', en: '18 or 30 months after graduation' },
    diplome: { fr: 'MASTER LMD ou MASTER ENS', en: 'MASTER LMD or MASTER ENS' },
    nom: { fr: 'Nom', en: 'Name' },
    nom_actuel: { fr: "Nom actuel, si l'établissement a été renommé", en: 'Current name, if renamed' },
    id_paysage: { fr: 'Identifiant dans le référentiel du ministère', en: "Identifier in the ministry's register" },
    nombre_reponses: { fr: 'Nombre de répondants', en: 'Number of respondents' },
    taux_reponse: { fr: 'Taux de réponse, en %', en: 'Response rate, in %' },
    poids_discipline: { fr: "Poids de la discipline, en %", en: 'Weight of the discipline, in %' },
    taux_insertion: { fr: 'En emploi, en % des diplômés présents sur le marché du travail', en: 'Employed, as a % of graduates in the labour market' },
    taux_emploi: { fr: 'En emploi, en % de tous les diplômés (2020 seulement)', en: 'Employed, as a % of all graduates (2020 only)' },
    taux_emploi_salarie: { fr: 'Salariés en France, en % de tous les diplômés (2020 seulement)', en: 'Employees in France, as a % of all graduates (2020 only)' },
    emplois_cadre: { fr: 'Emplois cadres, en %', en: 'Executive jobs, in %' },
    emplois_cadre_ou_prof_inter: { fr: 'Cadres ou professions intermédiaires, en %', en: 'Executive or intermediate jobs, in %' },
    emplois_stables: { fr: 'Emplois stables, en %', en: 'Permanent jobs, in %' },
    emplois_temps_plein: { fr: 'Temps plein, en %', en: 'Full-time jobs, in %' },
    emplois_hors_region: { fr: "Emplois hors de la région de l'université, en %", en: "Jobs outside the university's region, in %" },
    salaire_net_median: { fr: 'Salaire net médian, en euros par mois', en: 'Median net salary, in euros per month' },
    salaire_brut_annuel: { fr: 'Salaire brut annuel, en euros', en: 'Annual gross salary, in euros' },
    taux_chomage_regional: { fr: 'Taux de chômage régional, en % (source : INSEE)', en: 'Regional unemployment rate, in % (source: INSEE)' },
    salaire_median_regional: { fr: 'Salaire médian régional, en euros (source : INSEE)', en: 'Regional median salary, in euros (source: INSEE)' },
    salaire_regional_q1: { fr: 'Premier quartile du salaire régional', en: 'First quartile of the regional salary' },
    salaire_regional_q3: { fr: 'Troisième quartile du salaire régional', en: 'Third quartile of the regional salary' },
    pct_femmes: { fr: 'Femmes, en %', en: 'Women, in %' },
    pct_boursiers: { fr: 'Boursiers, en %', en: 'Scholarship holders, in %' },
    remarque: { fr: 'Remarque du ministère sur la qualité de la ligne', en: "The ministry's note on the quality of the row" },
    est_total: { fr: "1 si la ligne additionne d'autres disciplines", en: '1 if the row adds up other disciplines' },
};

/* ============================================================
   Component: TableCard
   ============================================================ */
function TableCard({ name, table, locale, startOpen = false }) {
    const t = useTranslations('Schema');
    const [expanded, setExpanded] = useState(startOpen);
    const { icon, color, type, [locale]: description } = TABLES[name];

    return (
        <div className={`schema-table-card ${type}`} style={{ '--table-color': color }}>
            <div className="schema-table-header">
                <div className="schema-table-name">
                    <span className="schema-table-icon" style={{ color }}>{icon}</span>
                    <h3>{name}</h3>
                    <span className={`schema-table-badge ${type}`}>{t(type)}</span>
                </div>
            </div>
            <div className="schema-table-meta">
                <span className="schema-table-rows"><Hash size={12} aria-hidden="true" /> {t('rows', { count: table.row_count })}</span>
                <span className="schema-table-cols">{t('columns', { count: table.columns.length })}</span>
            </div>
            <p className="schema-table-desc">{description}</p>

            <button type="button" className="schema-expand-btn" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                {expanded ? t('hide_columns') : t('show_columns', { count: table.columns.length })}
            </button>

            {expanded && (
                <div className="schema-columns-list" tabIndex={0} role="region" aria-label={t('select', { name })}>
                    {table.columns.map(col => {
                        const fk = table.foreign_keys.find(f => f.from_col === col.name);
                        const text = COLUMNS[`${name}.${col.name}`] || COLUMNS[col.name];
                        return (
                            <div key={col.name} className={`schema-col-row ${col.pk ? 'pk' : ''} ${fk ? 'fk' : ''}`}>
                                <div className="schema-col-icons">
                                    {col.pk && <Key size={12} className="schema-icon-pk" aria-label="PK" />}
                                    {fk && <Link2 size={12} className="schema-icon-fk" aria-label="FK" />}
                                </div>
                                <span className="schema-col-name">{col.name}</span>
                                <span className="schema-col-type">{col.type}</span>
                                {fk && <span className="schema-col-fk-ref"><ArrowRight size={10} aria-hidden="true" /> {fk.to_table}.{fk.to_col}</span>}
                                {text && <span className="schema-col-desc">{text[locale]}</span>}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

/* ============================================================
   Component: ERD Diagram (visual)
   ============================================================ */
function ERDDiagram({ schema, selectedTable, onSelect }) {
    const t = useTranslations('Schema');
    const BOX_W = 190;
    const BOX_H = 52;

    // Drawn from the table that is pointed at to the one that holds the key.
    const relations = Object.entries(schema).flatMap(([name, table]) => table.foreign_keys.map(fk => ({ from: fk.to_table, to: name })));

    function getAnchor(fromName, toName) {
        const from = TABLES[fromName];
        const to = TABLES[toName];
        const fCx = from.x + BOX_W / 2;
        const fCy = from.y + BOX_H / 2;
        const tCx = to.x + BOX_W / 2;
        const tCy = to.y + BOX_H / 2;

        let fx, fy, tx, ty;

        if (Math.abs(fCy - tCy) > Math.abs(fCx - tCx)) {
            // Vertical connection
            if (fCy < tCy) { fy = from.y + BOX_H; ty = to.y; } else { fy = from.y; ty = to.y + BOX_H; }
            fx = fCx; tx = tCx;
        } else {
            // Horizontal connection
            if (fCx < tCx) { fx = from.x + BOX_W; tx = to.x; } else { fx = from.x; tx = to.x + BOX_W; }
            fy = fCy; ty = tCy;
        }
        return { fx, fy, tx, ty };
    }

    return (
        <div className="schema-erd-container">
            <svg className="schema-erd-svg" viewBox="0 0 770 480" preserveAspectRatio="xMidYMid meet">
                <defs>
                    <marker id="arrow" viewBox="0 0 10 7" refX="10" refY="3.5" markerWidth="8" markerHeight="6" orient="auto-start-reverse">
                        <polygon points="0 0, 10 3.5, 0 7" fill="rgba(255,255,255,0.4)" />
                    </marker>
                </defs>

                {/* Relation lines */}
                {relations.map((rel, i) => {
                    const { fx, fy, tx, ty } = getAnchor(rel.from, rel.to);
                    const mx = (fx + tx) / 2;
                    const my = (fy + ty) / 2;
                    const isHighlight = selectedTable === rel.from || selectedTable === rel.to;
                    return (
                        <g key={i}>
                            <line
                                x1={fx} y1={fy} x2={tx} y2={ty}
                                stroke={isHighlight ? 'rgba(99,102,241,0.7)' : 'rgba(255,255,255,0.15)'}
                                strokeWidth={isHighlight ? 2.5 : 1.5}
                                strokeDasharray={isHighlight ? 'none' : '6 4'}
                                markerEnd="url(#arrow)"
                            />
                            <text x={mx} y={my - 6} textAnchor="middle" fill="rgba(255,255,255,0.5)" fontSize="10" fontWeight="600">
                                1:N
                            </text>
                        </g>
                    );
                })}

                {/* Table boxes */}
                {Object.entries(schema).map(([name, table]) => {
                    const pos = TABLES[name];
                    const isSelected = selectedTable === name;
                    return (
                        <g
                            key={name}
                            className="erd-table"
                            role="button"
                            tabIndex={0}
                            aria-pressed={isSelected}
                            onClick={() => onSelect(name)}
                            onKeyDown={e => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    onSelect(name);
                                }
                            }}
                        >
                            <rect
                                x={pos.x} y={pos.y}
                                width={BOX_W} height={BOX_H}
                                rx={10} ry={10}
                                fill={isSelected ? 'rgba(99,102,241,0.25)' : 'rgba(17,24,39,0.7)'}
                                stroke={isSelected ? pos.color : 'rgba(255,255,255,0.12)'}
                                strokeWidth={isSelected ? 2.5 : 1.5}
                            />
                            {/* Color accent bar */}
                            <rect
                                x={pos.x} y={pos.y}
                                width={5} height={BOX_H}
                                rx={2} fill={pos.color}
                                opacity={isSelected ? 1 : 0.6}
                            />
                            <text
                                x={pos.x + 18} y={pos.y + 22}
                                fill={isSelected ? '#fff' : 'rgba(255,255,255,0.85)'}
                                fontSize="13" fontWeight="700"
                                fontFamily="JetBrains Mono, monospace"
                            >
                                {name}
                            </text>
                            <text
                                x={pos.x + 18} y={pos.y + 38}
                                fill="rgba(255,255,255,0.65)" fontSize="11"
                            >
                                {t('rows', { count: table.row_count })}, {t('columns', { count: table.columns.length })}
                            </text>
                        </g>
                    );
                })}
            </svg>
        </div>
    );
}

/* ============================================================
   Main Page Component
   ============================================================ */
function Content({ schema }) {
    const t = useTranslations('Schema');
    const locale = useLocale();
    const { number } = useFormats();
    const [selectedTable, setSelectedTable] = useState(null);
    const [viewMode, setViewMode] = useState('erd'); // 'erd' | 'list'

    const names = Object.keys(TABLES).filter(name => schema[name]);
    const dimensions = names.filter(name => TABLES[name].type === 'dimension');
    const facts = names.filter(name => TABLES[name].type === 'fact');
    const relations = names.reduce((sum, name) => sum + schema[name].foreign_keys.length, 0);
    // The other ones are created by SQLite itself, for the keys.
    const indexes = names.flatMap(name => schema[name].indexes.filter(i => !i.startsWith('sqlite_')).map(index => [index, name]));
    const stats = [
        [Table2, names.length, 'tables'], [Layers, dimensions.length, 'dimensions'],
        [BarChart3, facts.length, 'fact_tables'], [Link2, relations, 'relations'],
    ];

    return (
        <>
            {/* Stats bar */}
            <div className="schema-stats-bar">
                {stats.map(([Icon, value, label]) => (
                    <div className="schema-stat" key={label}>
                        <Icon size={16} aria-hidden="true" />
                        <span><strong>{number(value)}</strong> {t(label)}</span>
                    </div>
                ))}

                <div style={{ flex: 1 }} />

                {/* View toggle */}
                <div className="schema-view-toggle">
                    {[['erd', 'view_diagram'], ['list', 'view_details']].map(([mode, label]) => (
                        <button key={mode} type="button" aria-pressed={viewMode === mode} className={viewMode === mode ? 'active' : ''} onClick={() => setViewMode(mode)}>
                            {t(label)}
                        </button>
                    ))}
                </div>
            </div>

            {/* ERD View */}
            {viewMode === 'erd' && (
                <div className="card schema-card">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                        <Info size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                        {t('erd_hint')}
                    </div>
                    <ERDDiagram schema={Object.fromEntries(names.map(name => [name, schema[name]]))} selectedTable={selectedTable} onSelect={name => setSelectedTable(prev => (prev === name ? null : name))} />

                    {selectedTable && (
                        <div style={{ marginTop: 24 }}>
                            <TableCard key={selectedTable} name={selectedTable} table={schema[selectedTable]} locale={locale} startOpen />
                        </div>
                    )}
                </div>
            )}

            {/* List View */}
            {viewMode === 'list' && (
                <>
                    {[['section_dimensions', Layers, dimensions], ['section_facts', BarChart3, facts]].map(([title, Icon, list]) => (
                        <section key={title} style={{ marginBottom: 32 }}>
                            <h2 className="schema-section-title" style={{ marginBottom: 12 }}><Icon size={18} aria-hidden="true" /> {t(title)}</h2>
                            <div className="schema-grid">
                                {list.map(name => <TableCard key={name} name={name} table={schema[name]} locale={locale} />)}
                            </div>
                        </section>
                    ))}

                    {/* Index info */}
                    <div className="card schema-card">
                        <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '1.05rem', fontWeight: 700, marginBottom: 16, color: 'var(--accent-light)' }}>
                            <Zap size={18} aria-hidden="true" /> {t('index_title')}
                        </h3>
                        <div className="schema-index-grid">
                            {indexes.map(([index, table]) => (
                                <div className="schema-index-card" key={index}>
                                    <code>{index}</code>
                                    <p>{t('index_on', { table })}</p>
                                </div>
                            ))}
                        </div>
                    </div>
                </>
            )}
        </>
    );
}

export default function SchemaPage() {
    const t = useTranslations('Schema');
    const schema = useApi('/api/sql/schema');

    return (
        <>
            <div className="page-header">
                <h1><Database className="page-header-icon" /> {t('title')}</h1>
                <p>{t('subtitle')}</p>
            </div>
            {schema.loading && <Loading />}
            {schema.error && <div className="card"><LoadError error={schema.error} onRetry={schema.retry} /></div>}
            {schema.data && <Content schema={schema.data} />}
        </>
    );
}
