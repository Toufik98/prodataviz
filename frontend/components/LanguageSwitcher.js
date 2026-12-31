'use client';

import { usePathname, useRouter } from 'next/navigation';

const NAMES = { fr: 'Français', en: 'English' };

export default function LanguageSwitcher({ currentLocale }) {
    const router = useRouter();
    const pathname = usePathname();

    const switchLocale = (locale) => {
        const page = pathname.replace(/^\/(fr|en)(?=\/|$)/, '').replace(/\/$/, '');
        // The choices made on the page are in the address: they follow.
        router.push(`/${locale}${page}/${window.location.search}`);
        router.refresh(); // Force client refetch with new locale cookie
    };

    return (
        <div className="lang-switcher">
            {Object.entries(NAMES).map(([locale, name]) => (
                <button
                    key={locale}
                    type="button"
                    lang={locale}
                    aria-label={`${locale.toUpperCase()} ${name}`}
                    aria-pressed={currentLocale === locale}
                    className={`lang-btn ${currentLocale === locale ? 'active' : ''}`}
                    onClick={() => switchLocale(locale)}
                >
                    {locale.toUpperCase()}
                </button>
            ))}
        </div>
    );
}
