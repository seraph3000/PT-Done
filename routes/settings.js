const express = require('express');
const { createAdapter, publicSettings, getDefinition, listAdapters, installLegacySettings } = require('../adapters');
const { loadSettings, saveSettings } = require('../core/settings');

const { validPrefix, uploadBytes } = require('../core/limits');
const router = express.Router();
const { getTranslator } = require('../core/i18n');
const { validateInput, options, invalid: invalidField } = require('../core/adapter-contract');

router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});

function invalid(message, code) {
    const error = new Error(message);
    error.status = 400;
    error.code = code;
    return error;
}

function fail(res, error) {
    if (error.status === 400) {
        const key = error.code;
        const known = typeof key === 'string' && (getTranslator('en').t(key) !== key || listAdapters().some(d => Object.hasOwn(d.translations.en || {}, key)));
        return res.status(400).json({ error: 'Invalid settings', error_code: known ? key : 'settings_failed' });
    }
    console.error('Settings operation failed');
    return res.status(502).json({
        error: 'Settings operation failed. Check the destination, credentials and permissions.',
        error_code: 'settings_failed'
    });
}

router.get('/', (req, res) => {
    try {
        res.json(publicSettings(loadSettings()));
    } catch (error) {
        fail(res, error);
    }
});

// Legacy API is isolated from the generic settings routes.
installLegacySettings(router, fail);

router.post('/check-connection', async (req, res) => {
    try {
        const { adapter: name, input } = req.body || {};
        const d = getDefinition(name), a = createAdapter(loadSettings(), name);
        if (!d.checkConnection) throw invalidField();
        await a.checkConnection(validateInput(d, input, a.publicConfig()));
        res.json({ success: true });
    } catch (error) { fail(res,error); }
});
router.post('/field-options', async (req, res) => {
    try {
        const { adapter: name, field, input } = req.body || {};
        const d = getDefinition(name), a = createAdapter(loadSettings(), name);
        if (!d.fields.some(f => f.key === field && f.optionsSource === 'remote')) throw invalidField();
        res.json({ options: options(await a.getFieldOptions(field,validateInput(d,input,a.publicConfig()))) });
    } catch (error) { fail(res,error); }
});

router.put('/', async (req, res) => {
    try {
        const settings = loadSettings();
        const input = req.body || {};
        const name = input.adapter ?? settings.adapter;
        const adapter = createAdapter(settings, name);
        const sizeInput = input.upload?.max_file_size_mb ?? settings.upload.max_file_size_mb;
        const maxSize = Number(sizeInput);
        const prefix = input.common?.prefix ?? settings.common.prefix;
        if (uploadBytes(sizeInput) === null) {
            throw invalid('添付容量の設定が正しくありません', 'invalid_max_size');
        }
        if (!validPrefix(prefix)) {
            throw invalid('タイトルプレフィックスが正しくありません', 'invalid_prefix');
        }

        const config = await adapter.prepareSettings(validateInput(getDefinition(name), input.adapters?.[name] || {}, adapter.publicConfig(), { complete: true }));
        settings.adapter = name;
        settings.common.prefix = prefix;
        settings.upload.max_file_size_mb = maxSize;
        settings.upload.max_files = 1;
        settings.adapters[name] = config;
        saveSettings(settings);
        res.json(publicSettings(settings));
    } catch (error) {
        fail(res, error);
    }
});

module.exports = router;
