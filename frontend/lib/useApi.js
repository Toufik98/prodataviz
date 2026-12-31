'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './api';

/**
 * Reads `path` (null: nothing to read). An answer is only returned for the path it belongs to,
 * so a slow reply never shows under other filters.
 */
export function useApi(path) {
    const [attempt, setAttempt] = useState(0);
    const [answer, setAnswer] = useState({ key: null });
    const key = path && `${attempt} ${path}`;

    useEffect(() => {
        if (!key) return;
        const controller = new AbortController();
        const settle = (result) => { if (!controller.signal.aborted) setAnswer({ key, ...result }); };
        apiFetch(path, { signal: controller.signal }).then(data => settle({ data }), error => settle({ error }));
        return () => controller.abort();
    }, [key, path]);

    const retry = useCallback(() => setAttempt(n => n + 1), []);
    const settled = answer.key === key;
    return {
        data: settled ? answer.data : undefined,
        error: settled ? answer.error : undefined,
        loading: Boolean(path) && !settled,
        /** The last answer, for a page that dims it while the next one loads. */
        previous: answer.data,
        retry,
    };
}
