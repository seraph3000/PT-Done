const express = require('express');
const { createAdapter, publicSettings } = require('../adapters');
const { loadSettings, saveSettings } = require('../core/settings');

const router = express.Router();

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
        return res.status(400).json({ error: error.message, error_code: error.code });
    }
    console.error('Settings operation failed');
    return res.status(502).json({
        error: '設定処理に失敗しました。Redmineの接続先・APIキー・権限を確認してください。',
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

// 既存の設定画面との互換性のためAPI名・JSON形式を維持する。
router.post('/projects', async (req, res) => {
    try {
        const adapter = createAdapter(loadSettings());
        res.json({ projects: await adapter.getDestinations(req.body || {}) });
    } catch (error) {
        fail(res, error);
    }
});

router.post('/project-options', async (req, res) => {
    try {
        const adapter = createAdapter(loadSettings());
        res.json(await adapter.getOptions(req.body || {}));
    } catch (error) {
        fail(res, error);
    }
});

router.put('/', async (req, res) => {
    try {
        const settings = loadSettings();
        const input = req.body || {};
        const name = input.adapter ?? settings.adapter;
        const adapter = createAdapter(settings, name);
        const maxSize = Number(input.upload?.max_file_size_mb ?? settings.upload.max_file_size_mb);
        const maxBytes = Math.floor(maxSize * 1024 * 1024);
        const prefix = input.common?.prefix ?? settings.common.prefix;
        if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || !Number.isFinite(maxSize)) {
            throw invalid('添付容量の設定が正しくありません', 'invalid_max_size');
        }
        if (typeof prefix !== 'string') {
            throw invalid('タイトルプレフィックスが正しくありません', 'invalid_prefix');
        }

        const config = await adapter.prepareSettings(input.adapters?.[name] || {});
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
