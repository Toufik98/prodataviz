'use client';

import { useTranslations } from 'next-intl';
import { LoadError, Loading } from './Status';

/** A titled panel that waits for `request`, and says when it failed. `children` receives the data. */
export default function ChartCard({ icon, title, request, children, className = '' }) {
    return (
        <section className={`chart-container ${className}`} aria-busy={request?.loading}>
            <h2 className="with-icon">{icon} {title}</h2>
            {request?.loading && <Loading />}
            {request?.error && <LoadError error={request.error} onRetry={request.retry} />}
            {(!request || request.data) && children(request?.data)}
        </section>
    );
}

/** The numbers behind a chart. `columns`: { label, num }. `rows`: { key, cells }. */
export function ValuesTable({ caption, columns, rows }) {
    const t = useTranslations('Common');
    return (
        <details className="values">
            <summary>{t('show_values')}</summary>
            <div className="data-table-wrapper" tabIndex={0} role="region" aria-label={caption}>
                <table className="data-table compact">
                    <caption className="sr-only">{caption}</caption>
                    <thead>
                        <tr>{columns.map(c => <th key={c.label} scope="col" className={c.num ? 'num' : ''}>{c.label}</th>)}</tr>
                    </thead>
                    <tbody>
                        {rows.map(row => (
                            <tr key={row.key}>
                                {row.cells.map((cell, i) => <td key={i} className={columns[i].num ? 'num' : ''}>{cell}</td>)}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </details>
    );
}
