'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, fixture } = require('../helpers/harness');
const { getTranslator } = require('../../core/i18n');

async function photo(name = 'sample-exif.jpg', filename = name) {
    return { name: filename, bytes: await fixture(name) };
}

function verifyUpload(h, response, source, mime, categoryId = 8) {
    assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(response.body.success, true);
    assert.equal(response.body.issue_id, 101);
    assert.equal(response.body.url, `${h.baseUrl}/issues/101`);
    assert.equal(h.mock.uploads.length, 1);
    assert.equal(h.mock.issues.length, 1);
    const sent = h.mock.uploads[0];
    const issue = h.mock.issues[0];
    assert.equal(sent.filename, source.name);
    assert.deepEqual(sent.body, source.bytes, 'Original bytes must be preserved');
    assert.equal(issue.project_id, 19);
    assert.equal(issue.tracker_id, 4);
    if (categoryId === null) assert.equal(Object.hasOwn(issue, 'category_id'), false);
    else assert.equal(issue.category_id, categoryId);
    assert.equal(issue.subject, response.body.subject);
    assert.equal(issue.uploads.length, 1);
    assert.equal(issue.uploads[0].filename, source.name);
    assert.equal(issue.uploads[0].token, sent.token);
    assert.ok((Array.isArray(mime) ? mime : [mime]).includes(issue.uploads[0].content_type));
    return issue;
}

for (const [name, mime, filename] of [
    ['sample.jpg', 'image/jpeg'], ['sample-exif.jpg', 'image/jpeg', 'sample.JPEG'],
    ['sample.png', 'image/png'], ['sample.webp', 'image/webp'],
    ['sample.heic', ['image/heic', 'image/heif']], ['sample.heif', ['image/heic', 'image/heif']],
    ['sample.avif', 'image/avif']
]) {
    test(`real file upload: ${filename || name}`, async t => {
        const h = await createHarness(t);
        const source = await photo(name, filename || name);
        const response = await h.upload({ files: [source] });
        verifyUpload(h, response, source, mime);
    });
}

test('GPS metadata and language travel through the real submission API', async t => {
    const h = await createHarness(t);
    const cfg = h.settings.loadSettings(); cfg.adapters.redmine.include_gps = true; h.settings.saveSettings(cfg);
    const source = await photo('sample-gps.jpg');
    const response = await h.upload({ files: [source], locale: 'en' });
    const issue = verifyUpload(h, response, source, 'image/jpeg');
    const { t: translate } = getTranslator('en');
    assert.equal(issue.subject, 'TEST_20260102_030405');
    assert.ok(issue.description.includes(`${translate('capture_date')}: 2026-01-02 03:04:05`));
    assert.ok(issue.description.includes(`${translate('latitude')}: 0.000000`));
    assert.ok(issue.description.includes(`${translate('altitude')}: 12.5 m`));
});

test('category-less project and empty prefix', async t => {
    const h = await createHarness(t, { categories: [] });
    const saved = h.settings.loadSettings();
    saved.common.prefix = '';
    saved.adapters.redmine.project_id = 20;
    h.settings.saveSettings(saved);
    const source = await photo();
    const response = await h.upload({ files: [source], categoryId: null });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(response.body.subject, '20260102_030405');
    assert.equal(h.mock.issues.length, 1);
    assert.equal(h.mock.issues[0].project_id, 20);
    assert.equal(Object.hasOwn(h.mock.issues[0], 'category_id'), false);
    assert.deepEqual(h.mock.uploads[0].body, source.bytes);
});

test('exact configured size is accepted', async t => {
    const source = await photo('sample.jpg');
    const h = await createHarness(t, { maxMB: source.bytes.length / 1048576 });
    const response = await h.upload({ files: [source] });
    verifyUpload(h, response, source, 'image/jpeg');
});

const invalid = [
    ['01 no photo', 400, 'no_photo', async () => ({ files: [] })],
    ['02 no category', 400, 'category_required', async () => ({ files: [await photo()], categoryId: null })],
    ['03 invalid category', 400, 'invalid_category', async () => ({ files: [await photo()], categoryId: 'invalid' })],
    ['04 unsupported extension', 415, 'unsupported_format', async () => ({ files: [await photo('sample.jpg', 'sample.txt')] })],
    ['05 fake JPEG', 415, 'unsupported_format', async () => ({ files: [await photo('invalid.jpg')] })],
    ['06 empty file', 415, 'unsupported_format', async () => ({ files: [await photo('empty.jpg')] })],
    ['07 one byte over size limit', 413, 'size_limit', async () => ({ files: [{ name: 'large.jpg', bytes: Buffer.alloc(1048577) }] })],
    ['08 multiple photos', 400, 'too_many_files', async () => ({ files: [await photo(), await photo()] })],
    ['image extension and signature mismatch', 415, 'unsupported_format', async () => ({ files: [await photo('sample.png', 'sample.jpg')] })]
];
for (const [name, status, errorCode, input] of invalid) {
    test(name, async t => {
        const h = await createHarness(t);
        const response = await h.upload(await input());
        assert.equal(response.status, status, JSON.stringify(response.body));
        assert.equal(response.body.error_code, errorCode);
        assert.equal(h.mock.uploads.length, 0);
        assert.equal(h.mock.issues.length, 0);
    });
}

test('unconfigured destination is rejected without sending photo', async t => {
    const h = await createHarness(t, { configured: false });
    const response = await h.upload({ files: [await photo()] });
    assert.equal(response.status, 400);
    assert.equal(response.body.error_code, 'settings_incomplete');
    assert.equal(h.mock.requests.length, 0);
});
