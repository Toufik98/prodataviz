'use client';

import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

/** The side panel. On a narrow screen it is a top bar, and its content opens with a button. */
export default function Sidebar({ logo, children }) {
    const t = useTranslations('Nav');
    const [open, setOpen] = useState(false);

    return (
        <aside
            className={`sidebar glass-panel ${open ? 'open' : ''}`}
            onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}
        >
            <div className="sidebar-bar">
                {logo}
                <button type="button" className="menu-btn" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
                    {open ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />} {t('menu')}
                </button>
            </div>
            {/* Following a link closes the panel. */}
            <div id="menu" className="sidebar-menu" onClick={e => { if (e.target.closest('a')) setOpen(false); }}>
                {children}
            </div>
        </aside>
    );
}
