'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createRequire } = require('node:module');
const { setTimeout: sleep } = require('node:timers/promises');
const { mockRedmine, listen, close, API_KEY, CATEGORIES } = require('./mock-redmine');

const ROOT = path.resolve(__dirname, '../..');
const FIXTURES = path.join(ROOT, 'test', 'fixtures', 'images');
const fixture = name => fs.readFile(path.join(FIXTURES, name));

// Real route modules run in an isolated copy, not the developer's working data/tmp.
async function createHarness(t, { maxMB = 1, categories = CATEGORIES, mode = 'ok', configured = true, secondAdapter = false } = {}) {
    // Tests use a synthetic destination, not the operator's optional URL policy.
    const previousPolicy = process.env.REDMINE_ALLOWED_URLS;
    delete process.env.REDMINE_ALLOWED_URLS;
    t.after(() => { if (previousPolicy !== undefined) process.env.REDMINE_ALLOWED_URLS = previousPolicy; });
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pt-done-test-'));
    const mock = mockRedmine();
    let api;
    t.after(async () => {
        try {
            if (api) await close(api);
            await close(mock.server);
            assert.equal(mock.state.errors.length, 0, mock.state.errors.map(String).join('\n'));
        } finally {
            // Explicitly unlink the node_modules junction/symlink before removing the sandbox.
            // Never recurse through the dependency link or remove the original project.
            const link = path.join(root, 'node_modules');
            try {
                if (process.platform === 'win32') await fs.rmdir(link);
                else await fs.unlink(link);
            } catch (error) { if (error.code !== 'ENOENT') throw error; }
            await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        }
    });
    for (const name of ['adapters', 'core', 'routes', 'public']) {
        await fs.cp(path.join(ROOT, name), path.join(root, name), { recursive: true });
    }
    if (secondAdapter) {
        const dir = path.join(root,'adapters','fixture-service');
        await fs.mkdir(dir);
        await fs.copyFile(path.join(ROOT,'test','fixtures','fixture-adapter.js'),path.join(dir,'index.js'));
        const registry = path.join(root,'adapters','index.js');
        await fs.writeFile(registry,(await fs.readFile(registry,'utf8')).replace("['redmine', require('./redmine')]", "['redmine', require('./redmine')], ['fixture-service', require('./fixture-service')]"));
    }
    // Use a local CommonJS package boundary; do not copy .env or data from the real installation.
    await fs.writeFile(path.join(root, 'package.json'), '{"type":"commonjs"}');
    await fs.access(path.join(ROOT, 'node_modules'));
    await fs.symlink(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    const localRequire = createRequire(path.join(root, 'package.json'));
    await fs.copyFile(path.join(ROOT, 'app.js'), path.join(root, 'app.js'));
    const settings = localRequire('./core/settings');
    const baseUrl = (await listen(mock.server)) + '/redmine7';
    mock.state.mode = mode;
    const config = settings.defaultSettings();
    config.common.prefix = 'TEST';
    config.upload.max_file_size_mb = maxMB;
    if (configured) Object.assign(config.adapters.redmine, {
        url: baseUrl, api_key: API_KEY, project_id: 19,
        project_name: 'Fixture project', tracker_id: 4, categories: structuredClone(categories)
    });
    settings.saveSettings(config);
    api = http.createServer();
    const apiUrl = await listen(api);
    api.on('request', localRequire('./app').createApp({ port: api.address().port, allowedHosts: '' }));

    async function request(endpoint, options = {}) {
        const response = await fetch(`${apiUrl}/api/${endpoint}`, { ...options, headers: { 'X-PT-Done': '1', ...options.headers }, signal: AbortSignal.timeout(15000) });
        return { status: response.status, body: await response.json(), headers: response.headers };
    }
    async function upload({ files = [], categoryId = 8, locale, adapter } = {}) {
        const form = new FormData();
        if (categoryId !== null) form.append('category_id', String(categoryId));
        if (locale !== undefined) form.append('locale', locale);
        if (adapter !== undefined) form.append('adapter', adapter);
        for (const file of files) form.append('photos', new Blob([file.bytes]), file.name);
        // Multipart with no photos still needs at least one field for the test case.
        if (files.length === 0 && categoryId === null && locale === undefined) form.append('locale', 'ja');
        const result = await request('upload', { method: 'POST', body: form });
        await checkCleanup();
        return result;
    }
    async function checkCleanup() {
        const dir = path.join(root, 'tmp');
        for (let i = 0; i < 50; i++) {
            const entries = await fs.readdir(dir).catch(error => {
                if (error.code === 'ENOENT') return [];
                throw error;
            });
            if (!entries.length) return;
            await sleep(100);
        }
        assert.fail('Upload left temporary files in sandbox');
    }
    const json = (endpoint, method, data) => request(endpoint, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    return { request, upload, json, mock: mock.state, baseUrl, apiUrl, settings, root, checkCleanup };
}

module.exports = { ROOT, FIXTURES, fixture, createHarness };
