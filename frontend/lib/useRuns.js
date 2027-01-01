'use client';

import { useRef, useState } from 'react';

/**
 * One run at a time. A run asked for meanwhile is not lost: it starts right after, and the last one asked wins.
 * Asking again for the text being run changes nothing.
 * `run` receives the text and a signal, and handles its own errors. `cancel` aborts that signal and forgets the run.
 */
export function useRuns(run) {
    const [running, setRunning] = useState(false);
    const current = useRef(null);

    const start = async (text) => {
        if (current.current) {
            current.current.next = text === current.current.text ? null : text;
            return;
        }
        const queue = current.current = { text, next: text, controller: new AbortController() };
        const { signal } = queue.controller;
        setRunning(true);
        while (queue.next !== null && !signal.aborted) {
            queue.text = queue.next;
            queue.next = null;
            await run(queue.text, signal);
        }
        if (signal.aborted) return; // another run may have started since
        current.current = null;
        setRunning(false);
    };
    const cancel = () => {
        current.current?.controller.abort();
        current.current = null;
        setRunning(false);
    };
    return [running, start, cancel];
}
