'use client';

import { useRef, useState } from 'react';

/**
 * One run at a time. A run asked for meanwhile is not lost: it starts right after, and the last one asked wins.
 * `run` handles its own errors.
 */
export function useRuns(run) {
    const [running, setRunning] = useState(false);
    const queue = useRef({ busy: false, next: null });

    const start = async (text) => {
        queue.current.next = text;
        if (queue.current.busy) return;
        queue.current.busy = true;
        setRunning(true);
        while (queue.current.next !== null) {
            const next = queue.current.next;
            queue.current.next = null;
            await run(next);
        }
        queue.current.busy = false;
        setRunning(false);
    };
    return [running, start];
}
