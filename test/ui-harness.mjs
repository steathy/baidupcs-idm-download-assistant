import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../panlinker-idm.user.js', import.meta.url), 'utf8');

export function createUi(language) {
    const start = source.indexOf('    const ui = {');
    if (start < 0) throw new Error('Language helper is not implemented');
    const end = source.indexOf('\n    // End assistant UI language helpers.', start);
    if (end < 0) throw new Error('Language helper end marker is missing');
    return new Function('GM_getValue', `${source.slice(start, end)}; return ui;`)(
        key => key === 'setting_language' ? language : undefined);
}

export function extractMethod(head, object = 'baidu') {
    const start = source.indexOf(head, source.indexOf(`    let ${object} = {`));
    if (start < 0) throw new Error('Missing method ' + head);
    let depth = 0;
    for (let i = source.indexOf('{', start); i < source.length; i++) {
        if (source[i] === '{') depth++;
        else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error('Unbalanced method ' + head);
}
