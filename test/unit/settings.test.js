'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { ROOT } = require('../helpers/harness');

test('settings defaults, round-trip persistence and no leftover temporary file', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pt-done-settings-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await fs.mkdir(path.join(root, 'core'));
    await fs.copyFile(path.join(ROOT, 'core', 'settings.js'), path.join(root, 'core', 'settings.js'));
    await fs.cp(path.join(ROOT, 'adapters'), path.join(root, 'adapters'), {recursive:true});
    await fs.copyFile(path.join(ROOT, 'core', 'adapter-contract.js'), path.join(root, 'core', 'adapter-contract.js'));
    const { defaultSettings, loadSettings, saveSettings } = require(path.join(root, 'core', 'settings.js'));
    const defaults = defaultSettings();
    assert.deepEqual(loadSettings(), defaults);
    assert.equal(defaults.adapter, 'redmine');
    assert.equal(defaults.upload.max_files, 1);
    defaults.common.prefix = 'FIXTURE';
    defaults.adapters.redmine.api_key = 'dummy';
    saveSettings(defaults);
    assert.deepEqual(loadSettings(), defaults);
    defaults.common.prefix = '';
    saveSettings(defaults);
    assert.deepEqual(loadSettings(), defaults);
    assert.deepEqual(await fs.readdir(path.join(root, 'data')), ['data.json']);
    if (process.platform !== 'win32') {
        assert.equal((await fs.stat(path.join(root, 'data'))).mode & 0o077, 0);
        assert.equal((await fs.stat(path.join(root, 'data', 'data.json'))).mode & 0o077, 0);
    }
});
