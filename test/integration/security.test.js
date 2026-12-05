'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createHarness, fixture } = require('../helpers/harness');

async function raw(h, endpoint, headers = {}, method = 'GET') {
    return new Promise((resolve, reject) => {
        const req = http.request(`${h.apiUrl}/api/${endpoint}`, { method, headers }, res => {
            let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }));
        });
        req.on('error', reject); req.end();
    });
}

test('security headers on live application and invalid Host rejected before routes', async t => {
    const h = await createHarness(t);
    const ok = await raw(h, 'health');
    assert.equal(ok.status, 200);
    assert.equal(ok.headers['x-powered-by'], undefined);
    assert.equal(ok.headers['x-content-type-options'], 'nosniff');
    assert.equal(ok.headers['x-frame-options'], 'DENY');
    assert.equal(ok.headers['referrer-policy'], 'no-referrer');
    assert.match(ok.headers['content-security-policy'], /frame-ancestors 'none'/);
    const blocked = await raw(h, 'settings', { Host: 'untrusted.example.test', 'X-Forwarded-Host': new URL(h.apiUrl).host });
    assert.equal(blocked.status, 421);
    assert.equal(JSON.parse(blocked.body).error_code, 'forbidden');
    assert.equal(h.mock.requests.length, 0);
});

test('mutating APIs reject missing custom header and cross-origin Fetch Metadata', async t => {
    const h = await createHarness(t);
    const before = h.settings.loadSettings();
    for (const [endpoint, method] of [['upload', 'POST'], ['settings/projects', 'POST'], ['settings/project-options', 'POST'], ['settings', 'PUT']]) {
        for (const headers of [{}, { 'X-PT-Done': '1', 'Sec-Fetch-Site': 'cross-site' }, { 'X-PT-Done': '1', 'Sec-Fetch-Site': 'same-site' }, { 'X-PT-Done': 'wrong' }]) {
            const r = await raw(h, endpoint, headers, method);
            assert.equal(r.status, 403, `${method} ${endpoint}`);
            assert.equal(JSON.parse(r.body).error_code, 'forbidden');
        }
    }
    assert.deepEqual(h.settings.loadSettings(), before);
    assert.equal(h.mock.requests.length, 0);
});

test('same-origin submission and settings read remain functional', async t => {
    const h = await createHarness(t);
    const form = new FormData();
    form.append('category_id', '8');
    form.append('photos', new Blob([await fixture('sample.jpg')]), 'sample.jpg');
    const r = await h.request('upload', { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin' }, body: form });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await raw(h, 'settings')).status, 200);
    assert.equal(h.mock.issues.length, 1);
});

test('nested, unexpected and duplicate multipart fields are rejected', async t => {
    const h = await createHarness(t);
    for (const fields of [[['category_id[1]', '8']], [['other', '8']], [['category_id','8'], ['category_id','8']]]) {
        const form = new FormData();
        for (const [name, value] of fields) form.append(name, value);
        form.append('photos', new Blob([await fixture('sample.jpg')]), 'sample.jpg');
        const r = await h.request('upload', { method: 'POST', body: form });
        assert.equal(r.status, 400, JSON.stringify(r.body));
        await h.checkCleanup();
    }
    assert.equal(h.mock.requests.length, 0);
});

test('settings rejects over-limit prefix and size without saving or contacting destination', async t => {
    const h = await createHarness(t);
    const before = h.settings.loadSettings();
    for (const [input, code] of [[{ common: { prefix: 'x'.repeat(240) } }, 'invalid_prefix'], [{ common: { prefix: 'a\nb' } }, 'invalid_prefix'], [{ upload: { max_file_size_mb: 1024.01 } }, 'invalid_max_size']]) {
        const result = await h.json('settings', 'PUT', input);
        assert.equal(result.status, 400);
        assert.equal(result.body.error_code, code);
    }
    assert.deepEqual(h.settings.loadSettings(), before);
    assert.equal(h.mock.requests.length, 0);
});

test('invalid legacy upload settings are rejected before sending a file', async t => {
    const h = await createHarness(t);
    const settings = h.settings.loadSettings();
    settings.upload.max_file_size_mb = 1025;
    h.settings.saveSettings(settings);
    const r = await h.upload({ files: [{ bytes: await fixture('sample.jpg'), name: 'sample.jpg' }] });
    assert.equal(r.status, 500);
    assert.equal(r.body.error_code, 'invalid_size_config');
    assert.equal(h.mock.requests.length, 0);
});
