import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../panlinker-idm.user.js', import.meta.url), 'utf8');
const start = source.indexOf('        chooseRpcResume(button, match) {');
let end = source.indexOf('{', start), depth = 0;
for (; end < source.length; end++) {
    if (source[end] === '{') depth++;
    if (source[end] === '}' && --depth === 0) break;
}
const method = source.slice(start, end + 1);

function choice() {
    const events = {}, timers = [], cleared = new Set();
    const controls = {};
    for (const name of ['resume', 'new', 'cancel']) controls[name] = {
        addEventListener: (_type, handler) => { events[name] = handler; },
        focus() { this.focused = true; },
    };
    const overlay = {
        style: {}, removed: false,
        addEventListener: (type, handler) => { events[type] = handler; },
        querySelector: selector => selector === '.pl-resume-details' ? {} : controls[/"(.+)"/.exec(selector)[1]],
        remove() { this.removed = true; },
    };
    const parent = {dataset: {}, appendChild: () => {}};
    const button = {isConnected: true, closest: () => parent};
    const schedule = (fn, ms) => { timers.push({fn, ms}); return timers.length; };
    const clear = id => cleared.add(id);
    const baidu = new Function('document', 'base', 'Date', 'setInterval', 'setTimeout', 'clearInterval', 'clearTimeout', 'Swal',
        `return {${method}};`)(
        {createElement: () => overlay}, {sizeFormat: n => String(n)}, {now: () => 0}, schedule, schedule, clear, clear,
        {close: () => { button.isConnected = false; }});
    const promise = baidu.chooseRpcResume(button, {name: 'file.bin', size: '1000', completedLength: '400', path: '/downloads/file.bin'});
    return {promise, button, overlay, controls, events, timers, cleared};
}

test('unanswered choice defaults to Resume after exactly 60 seconds', async () => {
    const ui = choice();
    assert.equal(ui.controls.resume.focused, true);
    assert.match(ui.controls.resume.textContent, /60/);
    const timeout = ui.timers.find(t => t.ms !== 1000);
    assert.equal(timeout.ms, 60000);
    timeout.fn();
    assert.equal(await ui.promise, 'resume');
    assert.equal(ui.overlay.removed, true);
    assert.equal(ui.cleared.size, 2);
});

test('Start new cancels the countdown and cannot later resume', async () => {
    const ui = choice();
    ui.events.new();
    assert.equal(await ui.promise, 'new');
    assert.equal(ui.cleared.size, 2);
    ui.timers.at(-1).fn();
    assert.equal(await ui.promise, 'new');
});

test('closing the download window cancels the pending default', async () => {
    const ui = choice();
    ui.events.cancel();
    assert.equal(ui.cleared.size, 2, 'cancel must clear the deadline before the closing animation');
    assert.equal(await ui.promise, 'cancel');
    assert.equal(ui.cleared.size, 2);
});

test('Escape cancels before the parent closing animation can race the timeout', async () => {
    const ui = choice();
    assert.equal(typeof ui.events.keydown, 'function');
    ui.events.keydown({key: 'Escape'});
    assert.equal(ui.cleared.size, 2);
    ui.timers.at(-1).fn();
    assert.equal(await ui.promise, 'cancel');
});
