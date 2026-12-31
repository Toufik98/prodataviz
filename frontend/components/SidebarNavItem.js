'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';

export default function SidebarNavItem({ href, label, icon, section }) {
    const t = useTranslations();
    const locale = useLocale();
    const pathname = usePathname();

    if (section) {
        return <div className="nav-section">{t(section)}</div>;
    }

    const target = `/${locale}${href === '/' ? '' : href}/`;
    const isActive = `${pathname.replace(/\/$/, '')}/` === target;

    return (
        <Link href={target} className={`nav-link ${isActive ? 'active' : ''}`} aria-current={isActive ? 'page' : undefined}>
            <span className="icon">{icon}</span>
            {t(label)}
        </Link>
    );
}
