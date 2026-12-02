import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createUi} from './ui-harness.mjs';

const source = readFileSync(new URL('../panlinker-idm.user.js', import.meta.url), 'utf8');
const start = source.indexOf('        chooseRpcResume(button, match) {');
let end = source.indexOf('{', start), depth = 0;
for (; end < source.length; end++) {
    if (source[end] === '{') depth++;
    if (source[end] === '}' && --depth === 0) break;
}
const method = source.slice(start, end + 1);

function choice(language) {
    const events = {}, timers = [], cleared = new Set();
    let now = 0;
    const controls = {};
    for (const name of ['resume', 'new', 'cancel']) controls[name] = {
        addEventListener: (_type, handler) => { events[name] = handler; },
        focus() { this.focused = true; },
    };
    const countdown = {textContent: ''};
    const progress = {style: {}, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }};
    const overlay = {
        style: {}, removed: false,
        addEventListener: (type, handler) => { events[type] = handler; },
        querySelector: selector => selector === '.pl-resume-details' ? {}
            : selector === '.pl-resume-countdown' ? countdown
            : selector === '.pl-resume-timer-bar' ? progress
            : controls[/"(.+)"/.exec(selector)[1]],
        remove() { this.removed = true; },
    };
    const parent = {dataset: {}, appendChild: () => {}};
    const button = {isConnected: true, closest: () => parent};
    const schedule = (fn, ms) => { timers.push({fn, ms}); return timers.length; };
    const clear = id => cleared.add(id);
    const baidu = new Function('document', 'base', 'Date', 'setInterval', 'setTimeout', 'clearInterval', 'clearTimeout', 'Swal', 'ui',
        `return {${method}};`)(
        {createElement: () => overlay}, {sizeFormat: n => String(n)}, {now: () => now}, schedule, schedule, clear, clear,
        {close: () => { button.isConnected = false; }}, createUi(language));
    const promise = baidu.chooseRpcResume(button, {name: 'file.bin', size: '1000', completedLength: '400', path: '/downloads/file.bin'});
    return {promise, button, overlay, controls, events, timers, cleared, countdown, progress, setNow: value => { now = value; }};
}

test('unanswered choice defaults to Resume after exactly 60 seconds', async () => {
    const ui = choice();
    assert.equal(ui.controls.resume.focused, true);
    assert.equal(ui.countdown.textContent, '60秒');
    const timeout = ui.timers.find(t => t.ms === 60000);
    assert.equal(timeout.ms, 60000);
    timeout.fn();
    assert.equal(await ui.promise, 'resume');
    assert.equal(ui.overlay.removed, true);
    assert.equal(ui.cleared.size, 2);
});

test('the countdown bar shrinks and changes from blue to red as time runs out', async () => {
    const ui = choice();
    const ticker = ui.timers.find(t => t.ms < 60000);
    assert.equal(ui.progress.style.width, '100%');
    assert.equal(ui.progress.style.backgroundColor, 'hsl(210, 85%, 50%)');
    ui.setNow(30000);
    ticker.fn();
    assert.equal(ui.progress.style.width, '50%');
    assert.equal(ui.progress.style.backgroundColor, 'hsl(285, 85%, 50%)');
    assert.equal(ui.countdown.textContent, '30秒');
    ui.setNow(60000);
    ticker.fn();
    assert.equal(ui.progress.style.width, '0%');
    assert.equal(ui.progress.style.backgroundColor, 'hsl(360, 85%, 50%)');
    assert.equal(ui.countdown.textContent, '0秒');
    ui.events.new();
    assert.equal(await ui.promise, 'new');
});

test('resume dialog uses Chinese by default and English when selected', async () => {
    for (const [language, title, resume, counter] of [
        [undefined, '发现未完成的下载', '继续下载', '60秒'],
        ['en', 'Unfinished download found', 'Resume', '60s'],
    ]) {
        const ui = choice(language);
        assert.ok(ui.overlay.innerHTML.includes(title));
        assert.ok(ui.overlay.innerHTML.includes('>' + resume + '</button>'));
        assert.equal(ui.countdown.textContent, counter);
        ui.events.new();
        assert.equal(await ui.promise, 'new');
    }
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
