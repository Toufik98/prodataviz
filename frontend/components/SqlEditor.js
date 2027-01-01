'use client';

import { useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';

// The browser takes the editor from this address: keep the version of `monaco-editor` in package-lock.json.
const MONACO = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.58.0/min/vs';
const Editor = dynamic(() => import('@monaco-editor/react').then(({ default: Editor, loader }) => {
    loader.config({ paths: { vs: MONACO } });
    return Editor;
}), { ssr: false });

/** The SQL editor. Ctrl+Enter gives `onRun` the text, which `value` may not hold yet; Tab moves on to the next control instead of being trapped. */
export default function SqlEditor({ value, onChange, onRun, height }) {
    const t = useTranslations('SqlLab');
    // The editor keeps the function it received first: it reads the current one here.
    const run = useRef(onRun);
    useEffect(() => { run.current = onRun; }, [onRun]);

    return (
        <Editor
            height={height}
            defaultLanguage="sql"
            value={value}
            onChange={text => onChange(text || '')}
            onMount={(editor, monaco) => editor.addAction({
                id: 'execute-query',
                label: t('btn_execute'),
                keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
                run: () => run.current(editor.getValue()),
            })}
            loading={t('editor_loading')}
            theme="vs-dark"
            options={{
                ariaLabel: t('editor'),
                tabFocusMode: true,
                fontSize: 14,
                fontFamily: "'JetBrains Mono', monospace",
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                wordWrap: 'on',
                padding: { top: 16 },
                cursorBlinking: 'smooth',
                cursorSmoothCaretAnimation: 'on',
                formatOnPaste: true,
                automaticLayout: true,
            }}
        />
    );
}
