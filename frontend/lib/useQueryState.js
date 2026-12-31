'use client';

import { useCallback } from 'react';
import { useSearchParams } from 'next/navigation';

/** Choices kept in the address: they survive a reload, the back button, a shared link and a change of language. */
export function useQueryState() {
    const params = useSearchParams();

    const update = useCallback((changes) => {
        const next = new URLSearchParams(window.location.search);
        for (const [name, value] of Object.entries(changes)) {
            if (Array.isArray(value)) next.set(name, value.join(',')); // empty too: nothing chosen, on purpose
            else if (value === '' || value == null) next.delete(name);
            else next.set(name, value);
        }
        const query = next.toString();
        window.history.pushState(null, '', query ? `?${query}` : window.location.pathname);
    }, []);

    return [params, update];
}

/** The parameter if it is one of `allowed`, else `fallback`: an address can be edited by hand. */
export function pick(params, name, allowed, fallback = '') {
    const value = params.get(name);
    return allowed.includes(value) ? value : fallback;
}
