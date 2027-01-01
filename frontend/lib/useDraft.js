'use client';

import { useRef, useState } from 'react';

function store(key, text) {
    try {
        if (text === null) window.sessionStorage.removeItem(key);
        else window.sessionStorage.setItem(key, text);
    } catch { /* storage refused: the text lives as long as the page */ }
}

function stored(key) {
    try {
        return window.sessionStorage.getItem(key);
    } catch {
        return null; // storage refused, or the server
    }
}

/**
 * The text of an editor, kept in this tab: it survives a reload and a visit to another page.
 * `initial` is for the editor, `text.current` is what it holds now, `save` receives each change,
 * `reset` goes back to `start`.
 */
export function useDraft(name, start) {
    const key = `prodataviz:texte:${name}`;
    const [initial, setInitial] = useState(() => stored(key) ?? start);
    const text = useRef(initial);

    const save = (value) => {
        text.current = value;
        store(key, value === start ? null : value);
    };
    const reset = () => {
        save(start);
        setInitial(start);
    };
    return { initial, text, save, reset };
}
