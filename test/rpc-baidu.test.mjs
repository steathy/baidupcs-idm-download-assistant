// Tests for the fork's Baidu RPC下载 (v1.1.0): the real methods taken out of panlinker-idm.user.js, run with
// fake base/pan objects - no browser, no network.   Run: node --test test/rpc-baidu.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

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
function makeBaidu({settings = {}, answer = OK_ANSWER, reject, final = {url: CDN, type: 'application/zip'}} = {}) {
    const calls = [];
    const values = {...SETTINGS, ...settings};
    const base = {
        getValue: (k) => values[k],
        post: async (url, data, headers, type) => {
            calls.push({url, data, headers, type});
            if (reject !== undefined) throw reject;
            return answer;
        },
    };
    const pan = {ua: 'pan.baidu.com', init: [], assistant: 'https://example.invalid/assistant'};
    const methods = ['        async sendLinkToRPC(', '        rpcFailText(res) {', '        cdnOf(final) {']
        .map(baiduMethod).filter(Boolean);
    const baidu = new Function('base', 'pan', 'final',
        `return {${methods.join(',\n')},\ngetBDUSS() { return ''; },\nasync getFinalLink() { return final; }};`)(base, pan, final);
    return {baidu, calls};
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
