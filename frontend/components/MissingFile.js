import { getTranslations } from 'next-intl/server';
import { RELOADED } from '@/lib/reloaded.mjs';

/**
 * Sent to the browser as text: it can use nothing from outside.
 * When a script of the first load is missing, React waits forever, without an error: only the page itself can tell.
 */
function watch(mark, texts) {
    let missing = false;
    const ours = address => address.includes('/_next/static/') && address.includes('.js');
    const failed = ({ target }) => {
        if (target.tagName === 'SCRIPT' && ours(target.src)) missing = true;
    };
    document.addEventListener('error', failed, true);
    window.addEventListener('load', () => {
        document.removeEventListener('error', failed, true);
        // A script may have failed before this one ran: a style sheet can hold it back.
        missing ||= performance.getEntriesByType('resource').some(file => ours(file.name) && file.responseStatus >= 400);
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
        add(card, 'button', texts.reload, 'btn btn-secondary btn-sm').onclick = () => window.location.reload();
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
