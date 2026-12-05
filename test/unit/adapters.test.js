'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const RedmineSubmissionAdapter = require('../../adapters/redmine-submission');
const { createAdapter, publicSettings } = require('../../adapters');

function config() {
    return {
        url: 'https://example.test/redmine7', api_key: 'test-key',
        project_id: 19, project_name: 'Test', tracker_id: 4,
        categories: [{ id: 8, name: 'Travel' }]
    };
}

function mockClient(failure = '') {
    const calls = [];
    class Client {
        constructor(connection) {
            this.baseUrl = connection.url.replace(/\/+$/, '');
            calls.push(['connection', connection.url, connection.api_key]);
        }
        async testConnection() { calls.push(['auth']); }
        async getProjects() {
            calls.push(['projects']);
            return [{ id: 19, name: 'Test', identifier: 'test', parent: { id: 1, name: 'Parent' } }];
        }
        async getProjectOptions(id) {
            calls.push(['options', id]);
            return { id: Number(id), name: 'New project', identifier: 'test',
                trackers: [{ id: 4, name: 'TODO' }], categories: [{ id: 9, name: 'New' }] };
        }
        async uploadFile(path, filename, contentType) {
            calls.push(['upload', path, filename, contentType]);
            if (failure === 'upload') throw new Error('upload failure');
            return { token: `token-${filename}`, filename, content_type: contentType };
        }
        async createIssue(issue) {
            calls.push(['issue', issue]);
            if (failure === 'issue') throw new Error('issue failure');
            return { id: 101, subject: issue.subject };
        }
    }
    return { Client, calls };
}

function sample(categoryId = 8) {
    return { files: [{ path: '/tmp/a', filename: 'a.jpg', contentType: 'image/jpeg' }],
        subject: 'TEST_20261205_123456', description: 'Date taken: 2026-12-05', categoryId };
}

test('explicit adapter registration and public settings hide the key', () => {
    const settings = { adapter: 'redmine', common: { prefix: 'TEST' }, upload: { max_files: 1 },
        adapters: { redmine: config(), unknown: { api_key: 'secret' } } };
    assert.ok(createAdapter(settings) instanceof RedmineSubmissionAdapter);
    assert.throws(() => createAdapter(settings, '../../data/data'), { status: 400, code: 'settings_incomplete' });
    const result = publicSettings(settings);
    assert.equal(result.adapters.redmine.api_key_set, true);
    assert.equal(Object.hasOwn(result.adapters.redmine, 'api_key'), false);
    assert.equal(Object.hasOwn(result.adapters, 'unknown'), false);
    assert.equal(settings.adapters.redmine.api_key, 'test-key');
});

test('configuration, cached categories and existing connection credentials', () => {
    const adapter = new RedmineSubmissionAdapter(config());
    assert.equal(adapter.isConfigured(), true);
    assert.deepEqual(adapter.getCategories(), [{ id: 8, name: 'Travel' }]);
    assert.equal(new RedmineSubmissionAdapter({}).isConfigured(), false);
    assert.deepEqual(adapter.connection({ url: 'https://example.test/redmine7/', api_key: '' }),
        { url: 'https://example.test/redmine7', api_key: 'test-key' });
    assert.throws(() => adapter.connection({ url: 'https://other.test' }), { code: 'key_for_new_url' });
    assert.throws(() => adapter.connection({ url: 'file:///tmp/x' }), { code: 'invalid_url' });
});

test('destination list and project options use the existing transport', async () => {
    const { Client, calls } = mockClient();
    const adapter = new RedmineSubmissionAdapter(config(), Client);
    assert.deepEqual(await adapter.getDestinations(), [{ id: 19, name: 'Test', identifier: 'test', parent: { id: 1 } }]);
    assert.equal((await adapter.getOptions({ project_id: '19' })).id, 19);
    await assert.rejects(adapter.getOptions({ project_id: 0 }), { code: 'select_project' });
    assert.deepEqual(calls.map(c => c[0]), ['connection', 'auth', 'projects', 'connection', 'options']);
});

test('settings preparation validates tracker, refreshes categories and preserves saved key', async () => {
    const { Client } = mockClient();
    const original = config();
    const adapter = new RedmineSubmissionAdapter(original, Client);
    const saved = await adapter.prepareSettings({ project_id: 20, tracker_id: 4, api_key: '' });
    assert.equal(saved.project_id, 20);
    assert.equal(saved.project_name, 'New project');
    assert.equal(saved.api_key, 'test-key');
    assert.deepEqual(saved.categories, [{ id: 9, name: 'New' }]);
    assert.equal(original.project_id, 19);
    await assert.rejects(adapter.prepareSettings({ tracker_id: 999 }), { code: 'invalid_tracker' });
});

test('submission builds Redmine payload and returns normalized result', async () => {
    const { Client, calls } = mockClient();
    const adapter = new RedmineSubmissionAdapter(config(), Client);
    const data = sample();
    const result = await adapter.submit(data);
    assert.deepEqual(result, { id: 101, subject: data.subject, url: 'https://example.test/redmine7/issues/101' });
    assert.deepEqual(calls[1], ['upload', '/tmp/a', 'a.jpg', 'image/jpeg']);
    assert.deepEqual(calls[2], ['issue', { project_id: 19, tracker_id: 4, subject: data.subject,
        description: data.description, uploads: [{ token: 'token-a.jpg', filename: 'a.jpg', content_type: 'image/jpeg' }], category_id: 8 }]);
});

test('category-less submission omits category and passes multiple file tokens in order', async () => {
    const { Client, calls } = mockClient();
    const adapter = new RedmineSubmissionAdapter(config(), Client);
    const data = sample(null);
    data.files.push({ path: '/tmp/b', filename: 'b.png', contentType: 'image/png' });
    await adapter.submit(data);
    const issue = calls.find(c => c[0] === 'issue')[1];
    assert.equal(Object.hasOwn(issue, 'category_id'), false);
    assert.deepEqual(issue.uploads.map(u => u.token), ['token-a.jpg', 'token-b.png']);
});

test('upload failure prevents issue creation; issue failure propagates', async () => {
    for (const failure of ['upload', 'issue']) {
        const { Client, calls } = mockClient(failure);
        const adapter = new RedmineSubmissionAdapter(config(), Client);
        await assert.rejects(adapter.submit(sample()), { message: `${failure} failure` });
        assert.equal(calls.filter(c => c[0] === 'issue').length, failure === 'issue' ? 1 : 0);
    }
});
