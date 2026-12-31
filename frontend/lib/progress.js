'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';

const listeners = new Set();
const memory = {}; // private browsing may refuse localStorage

function read(name) {
    try {
        return window.localStorage.getItem(name) ?? memory[name] ?? '{}';
    } catch {
        return memory[name] ?? '{}';
    }
}

function write(name, value) {
    memory[name] = value;
    try {
        if (value === '{}') window.localStorage.removeItem(name);
        else window.localStorage.setItem(name, value);
    } catch { /* kept in memory for this visit */ }
    listeners.forEach(notify => notify());
}

function parse(text) {
    try {
        const value = JSON.parse(text);
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
        return {};
    }
}

function subscribe(notify) {
    listeners.add(notify);
    window.addEventListener('storage', notify);
    return () => {
        listeners.delete(notify);
        window.removeEventListener('storage', notify);
    };
}

/** What the visitor has solved, as { id: value }, kept in this browser only. */
export function useProgress(topic) {
    const name = `prodataviz:${topic}`;
    const text = useSyncExternalStore(subscribe, () => read(name), () => '{}');
    const done = useMemo(() => parse(text), [text]);
    const save = useCallback((id, value) => {
        write(name, JSON.stringify({ ...parse(read(name)), [id]: value }));
    }, [name]);
    const erase = useCallback(() => write(name, '{}'), [name]);
    return { done, save, erase };
}
