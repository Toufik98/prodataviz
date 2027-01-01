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

const PREFIX = 'prodataviz:texte:';

/** Forgets the texts of this tab whose name starts with `start`. */
export function eraseDrafts(start) {
    try {
        for (const key of Object.keys(window.sessionStorage)) {
            if (key.startsWith(PREFIX + start)) window.sessionStorage.removeItem(key);
        }
    } catch { /* storage refused: nothing was kept */ }
}

/**
 * The text of an editor, kept in this tab: it survives a reload and a visit to another page.
 * `initial` is for the editor, `text.current` is what it holds now, `save` receives each change,
 * `reset` goes back to `start`: give `version` to the editor as its key, for a new one.
 */
export function useDraft(name, start) {
    const key = PREFIX + name;
    const [initial, setInitial] = useState(() => stored(key) ?? start);
    const [version, setVersion] = useState(0);
    const text = useRef(initial);

    const save = (value) => {
        text.current = value;
        store(key, value === start ? null : value);
    };
    const reset = () => {
        save(start);
        setInitial(start);
        setVersion(n => n + 1);
    };
    return { initial, version, text, save, reset };
}
