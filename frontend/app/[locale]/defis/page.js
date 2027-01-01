'use client';

import { useState } from 'react';
import { Bar, Line, Doughnut } from 'react-chartjs-2';
import { useTranslations, useLocale } from 'next-intl';
import { Star, Target, Lightbulb, Play, Loader2, XCircle, CheckCircle2, LockOpen, BarChart3, RotateCcw } from 'lucide-react';
import ProgressCard from '@/components/ProgressCard';
import SqlEditor from '@/components/SqlEditor';
import { LoadError, Loading, useErrorText } from '@/components/Status';
import { apiPost } from '@/lib/api';
import { COLORS, GRID, LEGEND, TOOLTIP } from '@/lib/charts';
import { useProgress } from '@/lib/progress';
import { eraseDrafts, useDraft } from '@/lib/useDraft';
import { useApi } from '@/lib/useApi';
import { useQueryState } from '@/lib/useQueryState';
import { useRuns } from '@/lib/useRuns';

/* Chart component for visualization challenges */
function ResultChart({ vizType, vizConfig, rows }) {
    if (!rows || rows.length === 0) return null;
    const cfg = vizConfig || {};
    const xKey = cfg.x;
    const yKey = cfg.y;
    const chartLabel = cfg.label || '';

    const baseChartOpts = {
        responsive: true,
        plugins: {
            legend: { display: false },
            tooltip: TOOLTIP,
        },
        scales: {
            x: { ticks: { color: '#94a3b8' }, grid: GRID },
            y: { ticks: { color: '#94a3b8' }, grid: GRID },
        },
    };

    if (vizType === 'bar') {
        return (
            <Bar
                data={{
                    labels: rows.map(r => r[xKey]),
                    datasets: [{ label: chartLabel, data: rows.map(r => r[yKey]), backgroundColor: COLORS[0], borderRadius: 8, borderSkipped: false }],
                }}
                options={baseChartOpts}
            />
        );
    }

    if (vizType === 'horizontal_bar') {
        return (
            <Bar
                data={{
                    labels: rows.map(r => r[cfg.y]),
                    datasets: [{ label: chartLabel, data: rows.map(r => r[cfg.x]), backgroundColor: COLORS[0], borderRadius: 8, borderSkipped: false }],
                }}
                options={{ ...baseChartOpts, indexAxis: 'y', scales: { ...baseChartOpts.scales, y: { ...baseChartOpts.scales.y, ticks: { ...baseChartOpts.scales.y.ticks, font: { size: 11 } }, grid: { display: false } } } }}
            />
        );
    }

    if (vizType === 'line') {
        return (
            <Line
                data={{
                    labels: rows.map(r => r[xKey]),
                    datasets: [{
                        label: chartLabel, data: rows.map(r => r[yKey]),
                        borderColor: '#6366f1', backgroundColor: 'rgba(99, 102, 241, 0.15)',
                        fill: true, pointRadius: 5,
                        pointBackgroundColor: '#6366f1', pointBorderColor: '#fff', pointBorderWidth: 2,
                    }],
                }}
                options={baseChartOpts}
            />
        );
    }

    if (vizType === 'multi_line') {
        const yKeys = Array.isArray(yKey) ? yKey : [yKey];
        const lineColors = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#3b82f6'];
        return (
            <Line
                data={{
                    labels: rows.map(r => r[xKey]),
                    datasets: yKeys.map((k, i) => ({
                        label: k, data: rows.map(r => r[k]),
                        borderColor: lineColors[i % lineColors.length],
                        backgroundColor: `${lineColors[i % lineColors.length]}20`,
                        fill: false, pointRadius: 4,
                        pointBackgroundColor: lineColors[i % lineColors.length],
                        pointBorderColor: '#fff', pointBorderWidth: 2,
                    })),
                }}
                options={{ ...baseChartOpts, plugins: { ...baseChartOpts.plugins, legend: LEGEND } }}
            />
        );
    }

    if (vizType === 'doughnut') {
        return (
            <div style={{ maxWidth: 350, margin: '0 auto' }}>
                <Doughnut
                    data={{
                        labels: rows.map(r => r[xKey]),
                        datasets: [{ data: rows.map(r => r[yKey]), backgroundColor: COLORS, borderWidth: 2, borderColor: 'rgba(5,7,13,0.8)' }],
                    }}
                    options={{
                        responsive: true,
                        plugins: {
                            legend: { position: 'bottom', labels: { color: '#e2e8f0', font: { size: 12, family: 'Inter' }, padding: 16 } },
                            tooltip: baseChartOpts.plugins.tooltip,
                        },
                    }}
                />
            </div>
        );
    }

    return null;
}

const GRADE_COLORS = { A: 'var(--success)', B: 'var(--info)', C: 'var(--warning)', D: '#fb923c', F: 'var(--danger)' };
const gradeColor = grade => GRADE_COLORS[grade] || 'var(--text-muted)';

/* The reference query, asked for only when the visitor wants to see it */
function Solution({ id, locale }) {
    const t = useTranslations('Defis');
    const [open, setOpen] = useState(false);
    const solution = useApi(open ? `/api/sql/challenges/${id}/solution?lang=${locale}` : null);

    return (
        <div className="card" style={{ marginBottom: 24 }}>
            <button type="button" className="btn btn-secondary btn-sm" aria-expanded={open} aria-controls="solution" onClick={() => setOpen(!open)}>
                {open ? <LockOpen size={16} aria-hidden="true" /> : <Lightbulb size={16} aria-hidden="true" />}
                {open ? t('btn_hide_solution') : t('btn_show_solution')}
            </button>
            <div id="solution">
                {solution.loading && <Loading />}
                {solution.error && <LoadError error={solution.error} onRetry={solution.retry} />}
                {solution.data && (
                    <>
                        <h2 className="solution-title">{t('solution_title')}</h2>
                        <pre className="solution-sql" tabIndex={0}>{solution.data.sql}</pre>
                        <p className="chart-note">{solution.data.explanation}</p>
                    </>
                )}
            </div>
        </div>
    );
}

function Challenge({ detail, locale, onSolved }) {
    const t = useTranslations('Defis');
    const errorText = useErrorText();
    const draft = useDraft(`defi-${detail.id}`, t('comment_default'));
    const [result, setResult] = useState(null);
    const [error, setError] = useState(null);
    const [showHints, setShowHints] = useState(0);

    const [loading, submit, cancel] = useRuns(async (query, signal) => {
        setError(null);
        setResult(null);
        try {
            const res = await apiPost(`/api/sql/challenges/${detail.id}/submit?lang=${locale}`, { sql: query }, signal);
            setResult(res);
            if (res.correct) onSolved(res.user_score);
        } catch (e) {
            if (!signal.aborted) setError(errorText(e));
        }
    });

    const reset = () => {
        cancel();
        draft.reset();
        setResult(null);
        setError(null);
    };

    return (
        <>
            {/* Question */}
            <div className="card" style={{ marginBottom: 24 }}>
                <h2 style={{ fontWeight: 700, marginBottom: 12, fontSize: '1.05rem', color: 'var(--accent-light)' }}>
                    <Target size={18} /> {t('question')}
                </h2>
                <p style={{ fontSize: '1rem', lineHeight: 1.7 }}>{detail.question}</p>

                {detail.expected_columns && (
                    <div style={{ marginTop: 16, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('expected_cols')}</span>
                        {detail.expected_columns.map(c => (
                            <span key={c} className="badge badge-info" style={{ fontFamily: 'var(--font-mono)' }}>{c}</span>
                        ))}
                        {detail.expected_row_count && (
                            <span className="badge badge-warning">{t('expected_rows', { count: detail.expected_row_count })}</span>
                        )}
                    </div>
                )}

                {/* Hints */}
                {showHints > 0 && (
                    <div style={{ marginTop: 20, padding: '16px', background: 'rgba(0,0,0,0.2)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--glass-border)' }}>
                        {detail.hints.slice(0, showHints).map((h, i) => (
                            <div key={i} style={{ fontSize: '0.9rem', marginBottom: i < showHints - 1 ? 8 : 0, display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                                <span style={{ marginTop: 2 }}><Lightbulb size={16} style={{ color: '#fbbf24' }} /></span> <span>{h}</span>
                            </div>
                        ))}
                    </div>
                )}
                {showHints < detail.hints.length && (
                    <button className="btn btn-secondary btn-sm" style={{ marginTop: 16 }}
                        onClick={() => setShowHints(h => h + 1)}>
                        <Lightbulb size={16} /> {t('hint_reveal', { current: showHints, total: detail.hints.length })}
                    </button>
                )}
            </div>

            {/* Editor */}
            <div className="editor-box">
                <div className="editor-toolbar">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => submit(draft.text.current)} aria-disabled={loading}>
                        {loading ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                        {loading ? t('btn_submitting') : t('btn_submit')}
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={reset}>
                        <RotateCcw size={16} aria-hidden="true" /> {t('reset')}
                    </button>
                </div>
                <SqlEditor key={draft.version} height="250px" initial={draft.initial} onChange={draft.save} onRun={submit} />
            </div>

            {error && (
                <div className="card" role="alert" style={{ borderColor: 'var(--danger)', marginBottom: 24, background: 'rgba(239, 68, 68, 0.1)' }}>
                    <p style={{ color: 'var(--danger)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}><XCircle size={16} /> {error}</p>
                </div>
            )}

            {/* Always there: a region that arrives with its text is not read. A refusal is an alert. */}
            <p className="sr-only" role="status" data-verdict>{result?.correct && t('announce_correct', { score: result.user_score })}</p>

            {/* Result */}
            {result && (
                <>
                    {/* Correct / Incorrect */}
                    <div className="card" style={{
                        borderColor: result.correct ? 'var(--success)' : 'var(--danger)',
                        borderWidth: 2,
                        marginBottom: 24,
                        boxShadow: result.correct ? '0 0 20px rgba(16, 185, 129, 0.2)' : '0 0 20px rgba(239, 68, 68, 0.2)'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 16 }}>
                            <span style={{ display: 'flex' }}>{result.correct ? <CheckCircle2 size={32} /> : <XCircle size={32} />}</span>
                            <span style={{ fontSize: '1.2rem', fontWeight: 800, color: result.correct ? 'var(--success)' : 'var(--danger)' }}>
                                {result.correct ? t('result_correct') : t('result_incorrect')}
                            </span>
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.9rem', fontWeight: 600 }}>
                                {t('result_rows_matched', { user: result.user_row_count, expected: result.expected_row_count })}
                            </span>
                        </div>
                        {result.message && <p role="alert" style={{ marginBottom: 16, lineHeight: 1.6 }}>{result.message}</p>}

                        {/* A wrong answer has no score: how fast it is does not matter. */}
                        {result.correct && (
                            <>
                            {/* Score comparison */}
                            <div className="score-comparison">
                                <div className="score-box">
                                    <div className="score-box-title">{t('score_yours')}</div>
                                    <div className={`grade-badge grade-${result.user_grade}`} style={{ margin: '12px auto', width: 64, height: 64, fontSize: '2rem' }}>
                                        {result.user_grade}
                                    </div>
                                    <div className="score-display" style={{ justifyContent: 'center' }}>
                                        <span className="score-value" style={{ color: gradeColor(result.user_grade), fontSize: '2rem' }}>{result.user_score}</span>
                                        <span className="score-max">/100</span>
                                    </div>
                                    <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginTop: 8, fontWeight: 500 }}>
                                        {result.user_time_ms} ms
                                    </div>
                                </div>

                                <div className="score-box">
                                    <div className="score-box-title">{t('score_optimal')}</div>
                                    <div className={`grade-badge grade-${result.optimal_grade}`} style={{ margin: '12px auto', width: 64, height: 64, fontSize: '2rem' }}>
                                        {result.optimal_grade}
                                    </div>
                                    <div className="score-display" style={{ justifyContent: 'center' }}>
                                        <span className="score-value" style={{ color: gradeColor(result.optimal_grade), fontSize: '2rem' }}>{result.optimal_score}</span>
                                        <span className="score-max">/100</span>
                                    </div>
                                    <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginTop: 8, fontWeight: 500 }}>
                                        {result.optimal_time_ms} ms
                                    </div>
                                </div>
                            </div>

                            {/* Feedback */}
                            <div style={{ marginTop: 24 }}>
                                <h4 style={{ fontSize: '0.95rem', color: 'var(--text-secondary)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: '1px' }}>
                                    {t('feedback_title')}
                                </h4>
                                <ul className="feedback-list" style={{ listStyle: 'none', padding: 0 }}>
                                    {result.user_feedback.map((f, i) => (
                                        <li key={i} className="feedback-item">{f}</li>
                                    ))}
                                </ul>
                            </div>
                            </>
                        )}
                    </div>

                    {/* Visualization chart for viz challenges */}
                    {result.correct && result.viz_type && result.user_rows && result.user_rows.length > 0 && (
                        <div className="chart-container" style={{ marginBottom: 24 }}>
                            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
                                <BarChart3 size={20} /> {t('viz_title')}
                            </h3>
                            <ResultChart
                                vizType={result.viz_type}
                                vizConfig={result.viz_config}
                                rows={result.user_rows}
                            />
                        </div>
                    )}
                </>
            )}

            <Solution id={detail.id} locale={locale} />
        </>
    );
}

export default function Defis() {
    const t = useTranslations('Defis');
    const locale = useLocale();
    // The open challenge is in the address: the back button returns to the list.
    const [params, update] = useQueryState();
    const { done: solved, save, erase } = useProgress('defis');
    const challenges = useApi(`/api/sql/challenges?lang=${locale}`);
    const list = challenges.data || [];
    const active = params.get('defi');
    const known = !challenges.data || list.some(c => String(c.id) === active);
    const detail = useApi(active && known && /^\d+$/.test(active) ? `/api/sql/challenges/${active}?lang=${locale}` : null);

    if (active) {
        return (
            <>
                <div className="page-header">
                    <div className="challenge-header">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => update({ defi: '' })}>
                            ← {t('btn_back')}
                        </button>
                        <h1>{detail.data ? `#${detail.data.id} — ${detail.data.title}` : t('title')}</h1>
                        {detail.data && (
                            <div className="challenge-level" role="img" aria-label={t('level', { level: detail.data.level })}>
                                {Array(detail.data.level).fill(0).map((_, i) => <Star key={i} size={14} fill="currentColor" style={{ color: '#fbbf24', margin: '0 2px' }} />)}
                            </div>
                        )}
                    </div>
                </div>
                {detail.loading && <Loading />}
                {detail.error && <div className="card"><LoadError error={detail.error} onRetry={detail.retry} /></div>}
                {!detail.loading && !detail.error && !detail.data && <p className="empty-note" role="alert">{t('unknown')}</p>}
                {detail.data && (
                    <Challenge
                        key={`${detail.data.id} ${locale}`}
                        detail={detail.data}
                        locale={locale}
                        onSolved={score => save(detail.data.id, Math.max(solved[detail.data.id] || 0, score))}
                    />
                )}
            </>
        );
    }

    const total = list.length || 20;
    const solvedCount = Math.min(total, Object.keys(solved).length);

    return (
        <>
            <div className="page-header">
                <h1><Target className="page-header-icon" /> {t('title')}</h1>
                <p>{t('subtitle')}</p>
            </div>

            <ProgressCard
                count={solvedCount}
                total={total}
                text={t('progress', { count: solvedCount, total })}
                note={t('kept')}
                eraseLabel={t('erase')}
                eraseConfirm={t('erase_confirm')}
                onErase={() => {
                    erase();
                    eraseDrafts('defi-');
                }}
            />

            {challenges.loading && <Loading label={t('loading')} />}
            {challenges.error && <div className="card"><LoadError error={challenges.error} onRetry={challenges.retry} /></div>}

            {/* Level sections */}
            {challenges.data && [1, 2, 3].map(level => (
                <section key={level} style={{ marginBottom: 48 }}>
                    <h2 className="level-title">{t(`level_${level}_title`).trim()}</h2>
                    <p className="level-desc">{t(`level_${level}_desc`)}</p>
                    <div className="challenge-grid">
                        {list.filter(c => c.level === level).map(c => (
                            <button key={c.id} type="button" className="challenge-card" onClick={() => update({ defi: c.id })}>
                                <span className="challenge-card-top">
                                    <span className="challenge-id">#{c.id}</span>
                                    {solved[c.id] != null && (
                                        <span className="badge badge-success">
                                            <CheckCircle2 size={12} aria-hidden="true" /> {t('solved')}, {solved[c.id]}/100
                                        </span>
                                    )}
                                </span>
                                <span className="challenge-title">{c.title}</span>
                                <span className="challenge-question">{c.question.length > 100 ? `${c.question.substring(0, 100)}…` : c.question}</span>
                                {c.has_viz && (
                                    <span className="badge badge-info" style={{ marginTop: 8, fontSize: '0.7rem' }}>
                                        <BarChart3 size={10} aria-hidden="true" /> {t('viz_badge')}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                </section>
            ))}
        </>
    );
}
