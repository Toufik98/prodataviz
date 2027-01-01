import { getTranslations } from 'next-intl/server';
import { RELOADED } from '@/lib/reloaded.mjs';

/**
 * Sent to the browser as text: it can use nothing from outside.
 * When a script of the first load is missing, React may wait for it, without an error: only the page itself can tell.
 */
function watch(mark, texts) {
    let missing = false;
    const ours = address => address.includes('/_next/static/') && address.includes('.js');
    const failed = ({ target }) => {
        if (target.tagName !== 'SCRIPT' || !ours(target.src)) return;
        missing = true;
        // The loader of Next.js waits forever for a tag that failed before it came. Without the tag, it asks again, then tells React.
        target.remove();
    };
    document.addEventListener('error', failed, true);
    // A script may have failed before this one ran: a style sheet can hold it back. The loader may be waiting already.
    const gone = performance.getEntriesByType('resource').filter(file => file.responseStatus >= 400).map(file => file.name);
    for (const script of [...document.scripts]) if (gone.includes(script.src)) script.dispatchEvent(new Event('error'));
    window.addEventListener('load', () => {
        document.removeEventListener('error', failed, true);
        if (!missing) return;
        let kept = false;
        try {
            if (!window.sessionStorage.getItem(mark)) {
                window.sessionStorage.setItem(mark, '1');
                window.location.reload();
                return;
            }
            kept = true;
        } catch { /* storage refused: nothing is kept, and nothing would stop a loop */ }

        const add = (parent, tag, text, className = '') => {
            const element = parent.appendChild(document.createElement(tag));
            element.className = className;
            element.textContent = text;
            return element;
        };
        const card = document.createElement('div');
        card.className = 'card load-error';
        card.setAttribute('role', 'alert');
        const line = add(add(card, 'p', ''), 'span', '');
        add(line, 'strong', texts.title);
        line.append(` ${texts.text}${kept ? ` ${texts.kept}` : ''}`);
        const button = add(card, 'button', texts.reload, 'btn btn-secondary btn-sm');
        // Until it has started, React stops the clicks at the document: only the window hears them before.
        window.addEventListener('click', ({ target }) => { if (target === button) window.location.reload(); }, true);
        const author = document.querySelector('.site-author');
        document.querySelector('main').replaceChildren(card, ...(author ? [author] : []));
    }, { once: true });
}

/** In the head, before the scripts it watches. PageError says the same for a file missing later. */
export default async function MissingFile({ locale }) {
    const t = await getTranslations({ locale, namespace: 'Common' });
    const texts = { title: t('page_error_title'), text: t('page_error'), kept: t('page_error_kept'), reload: t('reload') };
    const code = `(${watch})(${JSON.stringify(RELOADED)},${JSON.stringify(texts)})`;
    return <script dangerouslySetInnerHTML={{ __html: code.replace(/<\//g, '<\\/') }} />;
}
