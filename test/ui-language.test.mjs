import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createUi, extractMethod} from './ui-harness.mjs';

test('Chinese is the default, English is explicit, and an unknown setting falls back to Chinese', () => {
    for (const saved of [undefined, '', 'invalid', 'zh']) {
        const ui = createUi(saved);
        assert.equal(ui.language(), 'zh');
        assert.equal(ui.t('发送全部链接'), '发送全部链接');
        assert.equal(ui.t('继续下载'), '继续下载');
    }
    const ui = createUi('en');
    assert.equal(ui.language(), 'en');
    assert.equal(ui.t('发送全部链接'), 'Send all links');
    assert.equal(ui.t('继续下载'), 'Resume');
    assert.equal(ui.t('助手设置'), 'Assistant settings');
});

test('localization preserves values and server error text', () => {
    const value = '发送全部链接.zip?access_token=DUMMY';
    const ui = createUi('en');
    assert.equal(ui.t('发送失败：{message}', {message: value}), 'Send failed: ' + value);
    assert.equal(ui.t('设置 RPC 参数（当前为：{value}）', {value}), 'RPC settings (current: ' + value + ')');
    assert.equal(ui.t('Unauthorized'), 'Unauthorized');
});

test('default settings preserve a saved language and unrelated existing values', () => {
    for (const language of [undefined, 'en']) {
        const values = {setting_rpc_dir: '/custom'};
        if (language) values.setting_language = language;
        const base = {getValue: key => values[key], setValue: (key, value) => { values[key] = value; }};
        new Function('base', `return {${extractMethod('        initDefaultConfig()', 'base')}};`)(base).initDefaultConfig();
        assert.equal(values.setting_language, language || 'zh');
        assert.equal(values.setting_rpc_dir, '/custom');
    }
});

test('settings render both language choices and save selection through existing settings storage', () => {
    for (const language of [undefined, 'en']) {
        const ui = createUi(language), handlers = new Map();
        const values = {setting_rpc_domain: 'http://192.0.2.10', setting_rpc_port: '6800', setting_rpc_path: '/jsonrpc',
            setting_rpc_token: 'DUMMY', setting_rpc_dir: '/downloads/助手设置', setting_language: language};
        let shown;
        const base = {getValue: key => values[key], setValue: (key, value) => { values[key] = value; }};
        const doc = {off() {return this;}, on(event, selector, handler) {handlers.set(selector, handler); return this;}};
        const settings = new Function('base', 'ui', 'Swal', 'doc', 'pan', 'terminalType', 'message', 'history',
            `return {${extractMethod('        showSetting()', 'base')}};`)(base, ui,
            {fire: options => {shown = options; return {then() {}};}}, doc, {footer: '中文说明'},
            {wc: 'Windows CMD'}, {}, {});
        settings.showSetting();
        assert.equal(shown.title, language === 'en' ? 'Assistant settings' : '助手配置');
        assert.match(shown.html, /value="zh"/);
        assert.match(shown.html, /value="en"/);
        assert.ok(shown.html.includes(language === 'en' ? 'RPC host' : 'RPC主机'));
        assert.ok(shown.html.includes('/downloads/助手设置'), 'stored paths are not translated');
        handlers.get('.listener-language')({currentTarget: {value: 'en'}});
        assert.equal(values.setting_language, 'en');
        assert.equal(values.setting_rpc_token, 'DUMMY');
        handlers.get('.listener-language')({currentTarget: {value: 'zh'}});
        assert.equal(values.setting_language, 'zh');
    }
});

test('Baidu RPC markup localizes labels while preserving filenames, links and raw byte sizes', () => {
    for (const language of [undefined, 'en']) {
        const ui = createUi(language);
        const base = {sortByName() {},getExtension: () => 'zip',sizeFormat: () => '1 KiB',
            getValue: key => ({baidu_access_token: 'DUMMY', setting_rpc_domain: 'http://192.0.2.10',
                setting_rpc_port: '6800',setting_rpc_path: '/jsonrpc'})[key]};
        const baidu = new Function('base', 'ui', 'mode', 'pan', 'terminalType',
            `return {${extractMethod('        generateDom(list)')}};`)(base, ui, 'rpc', {}, {});
        const markup = baidu.generateDom([{filename: '发送全部链接.zip', dlink: 'https://example.test/助手设置?x=1', size: 1024}]);
        assert.ok(markup.includes('data-filename="发送全部链接.zip"'));
        assert.ok(markup.includes('data-link="https://example.test/助手设置?x=1&access_token=DUMMY"'));
        assert.ok(markup.includes('data-bytes="1024"'));
        assert.ok(markup.includes(language === 'en' ? '>Send all links</button>' : '>发送全部链接</button>'));
    }
});

test('outside click waits for every RPC row to succeed with no pending work or resume prompt', () => {
    const ui = createUi('en');
    const row = (sent, pending) => ({dataset: {rpcSent: sent, rpcPending: pending}, _rpcPending: undefined});
    let rows = [], prompt = false;
    const popup = {querySelectorAll: () => rows, querySelector: () => prompt ? {} : null};
    assert.equal(ui.canCloseRpc(popup), false);
    rows = [row('1'), row(undefined)];
    assert.equal(ui.canCloseRpc(popup), false);
    rows[1].dataset.rpcSent = '1';
    assert.equal(ui.canCloseRpc(popup), true);
    rows[1]._rpcPending = Promise.resolve();
    assert.equal(ui.canCloseRpc(popup), false);
    rows[1]._rpcPending = undefined;
    rows[1].dataset.rpcPending = '1';
    assert.equal(ui.canCloseRpc(popup), false);
    delete rows[1].dataset.rpcPending;
    prompt = true;
    assert.equal(ui.canCloseRpc(popup), false);
    assert.equal(ui.canCloseRpc(null), false);
});

test('Baidu outside-click dispatch preserves the API/IDM completion rule', () => {
    for (const mode of ['rpc', 'api']) {
        let captured;
        const popup = {};
        const ui = {dialogTitle: (_mode, value) => value, dialogFooter: (_mode, value) => value,
            t: value => value, canCloseRpc: p => p === popup};
        const Swal = {getPopup: () => popup, fire: options => { captured = options; return {then() {}}; }};
        const baidu = new Function('Swal', 'ui', 'mode', 'width', 'customClass',
            `return {${extractMethod('        showMainDialog(title, html, footer)')}};`)(Swal, ui, mode, 800, {});
        baidu.allLinksHandedOff = () => false;
        baidu.showMainDialog('Title', 'Body', 'Footer');
        assert.equal(captured.allowOutsideClick(), mode === 'rpc');
        if (mode === 'api') {
            baidu.allLinksHandedOff = () => true;
            assert.equal(captured.allowOutsideClick(), true);
        }
    }
});

test('all other site RPC dialogs use the same completion gate', () => {
    for (const site of ['ali', 'tianyi', 'xunlei', 'quark', 'yidong']) {
        let shown, ready = false;
        const ui = {dialogTitle: (_kind, title) => title, dialogFooter: (_kind, footer) => footer,
            canCloseRpc: () => ready};
        const Swal = {getPopup: () => ({}), fire: options => {shown = options; return {then() {}};}};
        const object = new Function('ui', 'Swal', 'mode', 'width', 'customClass',
            `return {${extractMethod('        showMainDialog(title, html, footer)', site)}};`)(ui, Swal, 'rpc', 800, {});
        object.showMainDialog('Title', 'Body', 'Footer');
        assert.equal(shown.allowOutsideClick(), false, site);
        ready = true;
        assert.equal(shown.allowOutsideClick(), true, site);
    }
});

test('Assistant settings menu does not start a download lookup, and mode clicks use the menu item', () => {
    for (const site of ['baidu', 'ali', 'tianyi', 'xunlei', 'quark', 'yidong']) {
        const handlers = new Map();
        let lookups = 0, spinners = 0;
        const doc = {on: (_event, selector, fn) => {handlers.set(selector, fn);}};
        const object = new Function('doc', 'document', 'Swal', 'mode', 'window',
            `return {${extractMethod('        addPageListener()', site)}, getMode() {return mode;}};`)(doc,
            {documentElement: {addEventListener() {}}}, {showLoading() {spinners++;}}, 'rpc', {addEventListener() {}});
        object.getPCSLink = () => {lookups++;};
        object.addPageListener();
        handlers.get('.pl-button-mode')({currentTarget: {dataset: {}}, target: {dataset: {}}});
        assert.equal(lookups, 0, site + ' settings should not fetch links');
        assert.equal(spinners, 0);
        handlers.get('.pl-button-mode')({currentTarget: {dataset: {mode: 'curl'}}, target: {dataset: {}}});
        assert.equal(object.getMode(), 'curl');
        assert.equal(lookups, 1);
    }
});
