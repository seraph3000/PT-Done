'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHarness } = require('../helpers/harness');
const { API_KEY } = require('../helpers/mock-redmine');

test('GET settings exposes key presence, not secret', async t => {
    const h = await createHarness(t);
    const result = await h.request('settings');
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(result.body.adapters.redmine.api_key_set, true);
    assert.equal(Object.hasOwn(result.body.adapters.redmine, 'api_key'), false);
    assert.ok(!JSON.stringify(result.body).includes(API_KEY));
});

test('project list and options use mock REST endpoints', async t => {
    const h = await createHarness(t);
    const list = await h.json('settings/projects', 'POST', {});
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.deepEqual(list.body.projects.map(p => p.id), [19, 20]);
    assert.deepEqual(list.body.projects[1].parent, { id: 19 });
    const options = await h.json('settings/project-options', 'POST', { project_id: 19 });
    assert.equal(options.status, 200, JSON.stringify(options.body));
    assert.equal(options.body.trackers[0].id, 4);
    assert.equal(options.body.categories[0].id, 8);
});

test('PUT changes project, refreshes categories and retains the key on disk', async t => {
    const h = await createHarness(t);
    const result = await h.json('settings', 'PUT', {
        common: { prefix: 'NEW' }, upload: { max_file_size_mb: 2 },
        adapters: { redmine: { project_id: 20, tracker_id: 4, api_key: '' } }
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.common.prefix, 'NEW');
    assert.equal(result.body.adapters.redmine.project_name, 'No categories');
    assert.deepEqual(result.body.adapters.redmine.categories, []);
    assert.equal(result.body.upload.max_file_size_mb, 2);
    const saved = h.settings.loadSettings();
    assert.equal(saved.adapters.redmine.api_key, API_KEY);
    assert.equal(saved.adapters.redmine.project_id, 20);
    assert.deepEqual(saved.adapters.redmine.categories, []);
    assert.equal(saved.common.prefix, 'NEW');
});

test('invalid tracker and size do not overwrite stored settings', async t => {
    const h = await createHarness(t);
    const before = h.settings.loadSettings();
    const tracker = await h.json('settings', 'PUT', { adapters: { redmine: { tracker_id: 999 } } });
    assert.equal(tracker.status, 400);
    assert.equal(tracker.body.error_code, 'invalid_tracker');
    const size = await h.json('settings', 'PUT', { upload: { max_file_size_mb: 0 } });
    assert.equal(size.status, 400);
    assert.equal(size.body.error_code, 'invalid_max_size');
    assert.deepEqual(h.settings.loadSettings(), before);
});
