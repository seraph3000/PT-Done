'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { validPrefix, uploadBytes } = require('../../core/limits');
const { cleanStaleUploads } = require('../../core/temp');
const Redmine = require('../../adapters/redmine/client');
const Submission = require('../../adapters/redmine');
const { installSecurity } = require('../../core/security');

test('prefix and upload configuration bounds, including byte boundary', () => {
    assert.ok(validPrefix('写真')); assert.ok(validPrefix('x'.repeat(239)));
    for (const value of ['x'.repeat(240), 'a\nb', 'a\u202eb', null, 12]) assert.equal(validPrefix(value), false);
    assert.equal(uploadBytes(1024), 1073741824);
    assert.equal(uploadBytes(1 / 1048576), 1);
    for (const value of [1024.01, 0, -1, Infinity, true, [], {}, '']) assert.equal(uploadBytes(value), null);
});

test('startup cleanup removes only named upload directories and preserves unrelated files', async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pt-done-stale-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const upload = await fs.mkdtemp(path.join(dir, 'upload-'));
    await fs.writeFile(path.join(upload, 'fixture.jpg'), 'dummy');
    await fs.writeFile(path.join(dir, 'upload-ABC123'), 'preserve regular file');
    await fs.mkdir(path.join(dir, 'unrelated'));
    await fs.mkdir(path.join(dir, 'upload-not-generated'));
    cleanStaleUploads(dir);
    assert.deepEqual((await fs.readdir(dir)).sort(), ['unrelated', 'upload-ABC123', 'upload-not-generated'].sort());
    cleanStaleUploads(dir);
});

test('Redmine pagination accepts normal pages and rejects invalid responses', async () => {
    const r = new Redmine({ url: 'https://example.test', api_key: 'dummy' });
    let n = 0;
    r.request = async () => ({ projects: [{ id: ++n }], total_count: 2, offset: n - 1 });
    assert.deepEqual(await r.getProjects(), [{ id: 1 }, { id: 2 }]);
    r.request = async () => ({ projects: [{ id: 1 }], total_count: '2' });
    await assert.rejects(r.getProjects(), /Invalid Redmine pagination/);
});

test('Redmine pagination stops repeated pages and enforces request-count ceiling', async () => {
    const r = new Redmine({ url: 'https://example.test', api_key: 'dummy' });
    r.request = async () => ({ projects: [{ id: 1 }], total_count: 999 });
    await assert.rejects(r.getProjects(), /repeated/);
    let n = 0;
    r.request = async () => ({ projects: [{ id: ++n }], total_count: 999 });
    await assert.rejects(r.getProjects(), /pagination limit/);
    assert.equal(n, 100);
});

test('optional destination policy blocks changed URLs and previously saved disallowed destinations', async t => {
    const previous = process.env.REDMINE_ALLOWED_URLS;
    t.after(() => { if (previous === undefined) delete process.env.REDMINE_ALLOWED_URLS; else process.env.REDMINE_ALLOWED_URLS = previous; });
    process.env.REDMINE_ALLOWED_URLS = 'https://example.test/redmine/';
    const config = { url: 'https://example.test/redmine', api_key: 'dummy', project_id: 1, tracker_id: 1 };
    class NeverConnect { constructor() { assert.fail('Disallowed destination was contacted'); } }
    const a = new Submission(config, NeverConnect);
    assert.ok(a.isConfigured());
    assert.equal(a.connection({}).url, config.url);
    assert.throws(() => a.connection({ url: 'https://other.test', api_key: 'dummy' }), { code: 'forbidden' });
    const blocked = new Submission({ ...config, url: 'https://other.test' }, NeverConnect);
    assert.equal(blocked.isConfigured(), false);
    await assert.rejects(blocked.submit({ files: [], subject: 'test', description: '' }), { code: 'forbidden' });
});

test('security middleware accepts explicitly configured exact Host and ignores forwarded Host', () => {
    const handlers = [];
    const app = { disable: name => assert.equal(name, 'x-powered-by'), use: (...args) => handlers.push(args.at(-1)) };
    installSecurity(app, { port: 14780, allowedHosts: ' photos.example.test,EXAMPLE.TEST:8443 ' });
    for (const [host, accepted] of [['photos.example.test', true], ['EXAMPLE.TEST:8443', true], ['127.0.0.1:14780', true], ['photos.example.test.invalid', false], ['photos.example.test:8080', false]]) {
        let next = false, status;
        const res = { set() {}, status(value) { status = value; return this; }, json() {} };
        handlers[0]({ headers: { host, 'x-forwarded-host': 'photos.example.test' } }, res, () => { next = true; });
        assert.equal(next, accepted, host);
        if (!accepted) assert.equal(status, 421);
    }
});

test('Redmine pagination rejects incomplete or inconsistent totals but accepts an empty collection', async () => {
    const r = new Redmine({ url: 'https://example.test', api_key: 'dummy' });
    r.request = async () => ({ projects: [], total_count: 0, offset: 0 });
    assert.deepEqual(await r.getProjects(), []);
    for (const pages of [
        [{ projects: [], total_count: 2, offset: 0 }],
        [{ projects: [{ id: 1 }], total_count: 2, offset: 0 }, { projects: [], total_count: 2, offset: 1 }],
        [{ projects: [{ id: 1 }], total_count: 2, offset: 0 }, { projects: [], total_count: 1, offset: 1 }],
        [{ projects: [{ id: 1 }], total_count: 2, offset: 0 }, { projects: [{ id: 2 }, { id: 3 }], total_count: 2, offset: 1 }],
        [{ projects: [{ id: 1 }], total_count: 2, offset: 0 }, { projects: [{ id: 2 }], total_count: 3, offset: 1 }]
    ]) {
        let n = 0;
        r.request = async () => pages[n++];
        await assert.rejects(r.getProjects(), /Invalid Redmine pagination/);
    }
});
