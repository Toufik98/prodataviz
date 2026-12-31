'use client';

import { Trash2 } from 'lucide-react';

/** How far the visitor is, and the button that forgets it. */
export default function ProgressCard({ count, total, text, note, eraseLabel, eraseConfirm, onErase }) {
    return (
        <div className="card progress-card">
            <span className="progress-text">{text}{note && <small>{note}</small>}</span>
            <div className="progress-bar" role="progressbar" aria-label={text} aria-valuemin={0} aria-valuemax={total} aria-valuenow={count}>
                <div className="progress-fill" style={{ width: `${(count / total) * 100}%` }} />
            </div>
            {count > 0 && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { if (window.confirm(eraseConfirm)) onErase(); }}>
                    <Trash2 size={16} aria-hidden="true" /> {eraseLabel}
                </button>
            )}
        </div>
    );
}
