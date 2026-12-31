'use client';

import { useEffect, useRef, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import { barOptions } from '@/lib/charts';
import { wrapLabel } from '@/lib/survey.mjs';

/** Horizontal bars whose names are always whole. `rows`: { texts, value, color }, each text on its own line or lines. */
export default function Bars({ title, rows, format, max }) {
    const box = useRef(null);
    const [width, setWidth] = useState(0);
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
        observer.observe(box.current);
        return () => observer.disconnect();
    }, []);

    // Chart.js leaves half of the width to the names, written in 12 px: 7 px a letter, 16 px of margin.
    const letters = Math.max(12, Math.floor((width / 2 - 16) / 7));
    const labels = rows.map(row => row.texts.flatMap(text => wrapLabel(text, letters)));
    const lines = Math.max(...labels.map(label => label.length));

    return (
        <div ref={box} style={{ height: 40 + rows.length * (lines * 15 + 14) }}>
            {width > 0 && (
                <Bar
                    aria-label={title}
                    data={{
                        labels,
                        datasets: [{
                            label: title,
                            data: rows.map(row => row.value),
                            backgroundColor: rows.map(row => row.color),
                            borderRadius: 8,
                            borderSkipped: false,
                            maxBarThickness: 32,
                        }],
                    }}
                    options={barOptions({ format, max })}
                />
            )}
        </div>
    );
}
