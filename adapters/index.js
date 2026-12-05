'use strict';

// アダプター追加時は、この登録表に実装クラスを追加する。
// 設定値をrequireのパスとして使用しない。
const registry = new Map([
    ['redmine', require('./redmine-submission')]
]);

function createAdapter(settings, name = settings.adapter) {
    const Adapter = registry.get(name);
    if (!Adapter) {
        const error = new Error('Unsupported destination adapter');
        error.status = 400;
        error.code = 'settings_incomplete';
        throw error;
    }
    return new Adapter(settings.adapters?.[name] || {});
}

function publicSettings(settings) {
    const result = structuredClone(settings);
    result.adapters = {};
    for (const name of registry.keys()) {
        if (Object.hasOwn(settings.adapters || {}, name)) {
            result.adapters[name] = createAdapter(settings, name).publicConfig();
        }
    }
    return result;
}

module.exports = { createAdapter, publicSettings };
