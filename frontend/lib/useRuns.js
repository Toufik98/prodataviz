'use client';

import { useRef, useState } from 'react';

/**
 * One run at a time. A run asked for meanwhile is not lost: it starts right after, and the last one asked wins.
 * Asking again for the text being run changes nothing.
 * `run` handles its own errors.
 */
export function useRuns(run) {
    const [running, setRunning] = useState(false);
    const queue = useRef({ busy: false, text: null, next: null });

    const start = async (text) => {
        queue.current.next = queue.current.busy && text === queue.current.text ? null : text;
        if (queue.current.busy) return;
        queue.current.busy = true;
        setRunning(true);
        while (queue.current.next !== null) {
            queue.current.text = queue.current.next;
            queue.current.next = null;
            await run(queue.current.text);
        }
        queue.current.busy = false;
        setRunning(false);
    };
    return [running, start];
}
