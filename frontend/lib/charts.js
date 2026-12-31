'use client';

import {
    Chart as ChartJS, CategoryScale, LinearScale, RadialLinearScale, BarElement, LineElement,
    PointElement, ArcElement, Title, Tooltip, Legend, Filler,
} from 'chart.js';

ChartJS.register(
    CategoryScale, LinearScale, RadialLinearScale, BarElement, LineElement,
    PointElement, ArcElement, Title, Tooltip, Legend, Filler,
);

if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    ChartJS.defaults.animation = false;
}

export const COLORS = [
    '#6366f1', '#a855f7', '#ec4899', '#f59e0b', '#10b981',
    '#3b82f6', '#ef4444', '#8b5cf6', '#06b6d4', '#84cc16',
];
/** Apart enough to tell five universities from each other. */
export const COMPARE_COLORS = ['#6366f1', '#ec4899', '#10b981', '#f59e0b', '#a855f7'];

export const TOOLTIP = {
    backgroundColor: 'rgba(17, 24, 39, 0.9)',
    titleFont: { family: "'Inter', sans-serif", size: 14 },
    bodyFont: { family: "'Inter', sans-serif", size: 13 },
    padding: 12,
    cornerRadius: 8,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
};
export const GRID = { color: 'rgba(255, 255, 255, 0.05)' };
export const LEGEND = { labels: { color: '#e2e8f0', font: { size: 12, family: 'Inter' } } };

/** Horizontal bars. The parent sets the height, so that labels stay readable on a phone. */
export function barOptions({ format, max }) {
    return {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: 'y',
        plugins: {
            legend: { display: false },
            tooltip: { ...TOOLTIP, callbacks: { label: c => format(c.parsed.x) } },
        },
        scales: {
            x: { beginAtZero: true, max, ticks: { color: '#94a3b8', maxTicksLimit: 6, maxRotation: 0, autoSkipPadding: 16, callback: v => format(v) }, grid: GRID },
            y: { ticks: { color: '#e2e8f0', font: { size: 12, weight: '500' }, autoSkip: false }, grid: { display: false } },
        },
    };
}

export const shorten = (text, max = 20) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
