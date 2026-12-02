// Tests for the fork's Baidu RPC下载 (v1.1.0): the real methods taken out of panlinker-idm.user.js, run with
// fake base/pan objects - no browser, no network.   Run: node --test test/rpc-baidu.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createUi} from './ui-harness.mjs';

const SRC = readFileSync(new URL('../panlinker-idm.user.js', import.meta.url), 'utf8');
const BAIDU_START = '    let baidu = {';
const BAIDU_END = '    let ali = {';

// The source of one method of the baidu object, from its definition head (e.g. "        async sendLinkToRPC(")
// to its closing brace; null when the method does not exist. Brace counting is enough: these methods have no
// unbalanced braces inside strings.
function baiduMethod(head) {
    const from = SRC.indexOf(BAIDU_START), to = SRC.indexOf(BAIDU_END);
    const i = SRC.indexOf(head, from);
    if (from < 0 || i < 0 || i > to) return null;
    let depth = 0;
    for (let j = SRC.indexOf('{', i); j < SRC.length; j++) {
        if (SRC[j] === '{') depth++;
        else if (SRC[j] === '}' && --depth === 0) return SRC.slice(i, j + 1);
    }
    throw new Error('unbalanced braces after ' + head);
}

const DLINK = 'https://d.pcs.baidu.com/file/0123abcd?fid=1-2-3&dstime=1&rt=sh&sign=FDtAER&expires=8h&chkbd=0&chkv=3&dp-logid=1&dp-callid=0&r=1&access_token=TEST.TOKEN';
const CDN = 'https://xafj-ct11.baidupcs.com/file/0123abcd?bkt=en-1&fid=1-2-3&sign=FDTAXUbGER&expires=8h&rt=pr';
const OK_ANSWER = {jsonrpc: '2.0', id: 1, result: '0123456789abcdef'};
const SETTINGS = {
    setting_rpc_domain: 'http://192.0.2.10', setting_rpc_port: '6800', setting_rpc_path: '/jsonrpc',
    setting_rpc_token: 's3cret-for-tests', setting_rpc_dir: '',
};

// A baidu object made of the real RPC methods plus fakes for what they call. getBDUSS is empty, as in a browser
// without the author's 网盘助手 extension; getFinalLink answers `final` (used by option A only).
function makeBaidu({settings = {}, answer = OK_ANSWER, reject, replies, choice = 'resume', final = {url: CDN, type: 'application/zip'}} = {}) {
    const calls = [];
    const values = {...SETTINGS, ...settings};
    const base = {
        getValue: (k) => values[k],
        post: async (url, data, headers, type) => {
            calls.push({url, data, headers, type});
            if (reject !== undefined) throw reject;
            if (replies && data.method in replies) return replies[data.method];
            return answer;
        },
    };
    const pan = {ua: 'pan.baidu.com', init: [], assistant: 'https://example.invalid/assistant'};
    const methods = ['        async sendLinkToRPC(', '        rpcFailText(res) {', '        cdnOf(final) {']
        .map(baiduMethod).filter(Boolean);
    const baidu = new Function('base', 'pan', 'final', 'ui',
        `return {${methods.join(',\n')},\ngetBDUSS() { return ''; },\nasync getFinalLink() { return final; }};`)(base, pan, final, createUi());
    const choices = [];
    baidu.chooseRpcResume = async (_button, match) => { choices.push(match); return choice; };
    return {baidu, calls, choices};
}

test('sends without BDUSS (the 网盘助手 extension is not needed)', async () => {
    const {baidu, calls} = makeBaidu();
    const res = await baidu.sendLinkToRPC('测试 file.zip', DLINK);
    assert.deepEqual(res, {ok: true});
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://192.0.2.10:6800/jsonrpc');
    assert.equal(calls[0].data.method, 'aria2.addUri');
    assert.equal(calls[0].data.params[0], 'token:s3cret-for-tests');
    assert.equal(calls[0].data.params[2].out, '测试 file.zip');
    assert.doesNotMatch(JSON.stringify(calls[0]), /cookie|bduss/i);
});

test('sends the save folder only when one is set', async () => {
    const blank = makeBaidu({settings: {setting_rpc_dir: '   '}});
    await blank.baidu.sendLinkToRPC('a.zip', DLINK);
    assert.equal('dir' in blank.calls[0].data.params[2], false);
    const set = makeBaidu({settings: {setting_rpc_dir: ' /downloads/baidu '}});
    await set.baidu.sendLinkToRPC('a.zip', DLINK);
    assert.equal(set.calls[0].data.params[2].dir, '/downloads/baidu');
});

test("shows the RPC program's error", async () => {
    const {baidu} = makeBaidu({answer: {jsonrpc: '2.0', id: 1, error: {code: 1, message: 'Unauthorized'}}});
    const res = await baidu.sendLinkToRPC('a.zip', DLINK);
    assert.deepEqual(res, {ok: false, message: 'Unauthorized'});
    assert.equal(baidu.rpcFailText(res), '发送失败：Unauthorized');
});

test('reports a network error', async () => {
    const refused = makeBaidu({reject: {status: 0, error: 'net::ERR_CONNECTION_REFUSED'}});
    assert.deepEqual(await refused.baidu.sendLinkToRPC('a.zip', DLINK), {ok: false, message: 'net::ERR_CONNECTION_REFUSED'});
    const bare = makeBaidu({reject: {}});
    assert.deepEqual(await bare.baidu.sendLinkToRPC('a.zip', DLINK), {ok: false, message: '网络错误'});
});

test('no site has the "查看下载任务" button (it sent the RPC secret to a third-party site)', () => {
    assert.equal(SRC.includes('listener-rpc-task'), false);
    assert.equal(SRC.includes('/?rpc=${base.e(rpc)}'), false);
});
test('option B: the dlink with its access token, and only the pan.baidu.com User-Agent header', async () => {
    const {baidu, calls} = makeBaidu();
    await baidu.sendLinkToRPC('测试 file.zip', DLINK);
    assert.deepEqual(calls[0].data.params[1], [DLINK]);
    assert.deepEqual(calls[0].data.params[2], {out: '测试 file.zip', header: ['User-Agent: pan.baidu.com']});
});

const REFRESH_METHODS = ['aria2.addUri', 'mdm.findResumable', 'mdm.refreshUri'];
const MATCH = {gid: '0123456789abcdef', name: '测试 file.zip', size: '1000', completedLength: '400', path: '/downloads/测试 file.zip'};
const refreshReplies = (match = MATCH) => ({
    'system.listMethods': {result: REFRESH_METHODS},
    'mdm.findResumable': {result: match},
    'mdm.refreshUri': {result: MATCH.gid},
});

test('refreshes the matching stopped task instead of adding a new download', async () => {
    const {baidu, calls, choices} = makeBaidu({replies: refreshReplies()});
    assert.deepEqual(await baidu.sendLinkToRPC('测试 file.zip', DLINK, '1000'), {ok: true, resumed: true});
    assert.deepEqual(calls.map(c => c.data.method), ['system.listMethods', 'mdm.findResumable', 'mdm.refreshUri']);
    assert.deepEqual(calls[1].data.params.slice(1), ['测试 file.zip', '1000']);
    assert.deepEqual(calls[2].data.params.slice(1), [MATCH.gid, DLINK, '测试 file.zip', '1000']);
    assert.deepEqual(choices, [MATCH]);
});

test('Start new creates a new task even when a resumable match exists', async () => {
    const {baidu, calls} = makeBaidu({replies: refreshReplies(), choice: 'new'});
    assert.deepEqual(await baidu.sendLinkToRPC('测试 file.zip', DLINK, 1000), {ok: true});
    assert.equal(calls.at(-1).data.method, 'aria2.addUri');
    assert.equal(calls.some(c => c.data.method === 'mdm.refreshUri'), false);
});

test('closing a resume choice sends neither a new task nor a refresh', async () => {
    const {baidu, calls} = makeBaidu({replies: refreshReplies(), choice: 'cancel'});
    const result = await baidu.sendLinkToRPC('测试 file.zip', DLINK, 1000);
    assert.equal(result.cancelled, true);
    assert.deepEqual(calls.map(c => c.data.method), ['system.listMethods', 'mdm.findResumable']);
});

test('no match and servers without refresh support retain normal addUri behavior', async () => {
    for (const replies of [refreshReplies(null), {'system.listMethods': {result: ['aria2.addUri']}}]) {
        const {baidu, calls, choices} = makeBaidu({replies});
        assert.deepEqual(await baidu.sendLinkToRPC('测试 file.zip', DLINK, 1000), {ok: true});
        assert.equal(calls.at(-1).data.method, 'aria2.addUri');
        assert.equal(choices.length, 0);
    }
});

test('a stale match rejected by MDM is reported without starting a duplicate', async () => {
    const replies = {...refreshReplies(), 'mdm.refreshUri': {error: {message: 'download is no longer stopped'}}};
    const {baidu, calls} = makeBaidu({replies});
    assert.deepEqual(await baidu.sendLinkToRPC('测试 file.zip', DLINK, 1000), {ok: false, message: 'download is no longer stopped'});
    assert.equal(calls.some(c => c.data.method === 'aria2.addUri'), false);
});

test('bulk sends are serialized, duplicate clicks share work, and detached rows are skipped', async () => {
    const view = {};
    for (const name of ['find', 'remove', 'prepend', 'toggleClass', 'text']) view[name] = () => view;
    const baidu = new Function('$', 'base', 'ui', `return {${baiduMethod('        queueRpcSend(')}};`)(
        () => view, {createLoading: () => ''}, createUi());
    const sent = [];
    let finishFirst;
    baidu.sendLinkToRPC = async name => {
        sent.push(name);
        if (name === 'first') await new Promise(resolve => { finishFirst = resolve; });
        return {ok: true};
    };
    const button = name => ({isConnected: true, dataset: {filename: name, link: DLINK, bytes: '1000'}});
    const first = button('first'), second = button('second'), closed = button('closed');
    const p1 = baidu.queueRpcSend(first);
    assert.equal(baidu.queueRpcSend(first), p1);
    const p2 = baidu.queueRpcSend(second), p3 = baidu.queueRpcSend(closed);
    closed.isConnected = false;
    await Promise.resolve();
    assert.deepEqual(sent, ['first']);
    assert.equal(second.disabled, true);
    finishFirst();
    await Promise.all([p1, p2, p3]);
    assert.deepEqual(sent, ['first', 'second']);
    assert.equal(first.disabled, false);
    assert.equal(first._rpcPending, undefined);
});

test('closing animation cancels queued rows while their DOM is still attached', async () => {
    const view = {};
    for (const name of ['find', 'remove', 'prepend', 'toggleClass', 'text']) view[name] = () => view;
    const baidu = new Function('$', 'base', 'ui', `return {${baiduMethod('        queueRpcSend(')}};`)(
        () => view, {createLoading: () => ''}, createUi());
    const popup = {dataset: {}};
    baidu.rpcFailText = () => 'Cancelled';
    const button = name => ({isConnected: true, closest: () => popup, dataset: {filename: name, link: DLINK, bytes: '1000'}});
    const sent = [];
    let finish;
    baidu.sendLinkToRPC = async name => {
        sent.push(name);
        if (name === 'first') await new Promise(resolve => { finish = resolve; });
        return {ok: false, cancelled: true};
    };
    const first = baidu.queueRpcSend(button('first'));
    const second = baidu.queueRpcSend(button('second'));
    await Promise.resolve();
    popup.dataset.rpcClosing = '1';
    finish();
    await Promise.all([first, second]);
    assert.deepEqual(sent, ['first']);
});
