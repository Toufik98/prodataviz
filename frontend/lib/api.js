export const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/projects/prodataviz';

const TIMEOUT_MS = 15000;

/** `kind`: "timeout", "network" or "http". `detail`: the API's own sentence, when it wrote one. */
export class ApiError extends Error {
    constructor(kind, { status, detail } = {}) {
        super(detail || kind);
        this.kind = kind;
        this.status = status;
        this.detail = detail;
    }
}

export async function apiFetch(path, { signal, headers, ...options } = {}) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal?.aborted) cancel();
    signal?.addEventListener('abort', cancel, { once: true });
    let late = false;
    const timer = setTimeout(() => { late = true; cancel(); }, TIMEOUT_MS);

    try {
        const res = await fetch(`${API_BASE}${path}`, {
            ...options,
            signal: controller.signal,
            headers: { ...(options.body && { 'Content-Type': 'application/json' }), ...headers },
        });
        if (!res.ok) {
            const body = await res.json().catch(() => null);
            // A refused filter comes back as a list written for developers.
            const detail = typeof body?.detail === 'string' ? body.detail : undefined;
            throw new ApiError('http', { status: res.status, detail });
        }
        return await res.json();
    } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(late ? 'timeout' : 'network');
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
    }
}

export async function apiPost(path, body, signal) {
    return apiFetch(path, { method: 'POST', body: JSON.stringify(body), signal });
}
