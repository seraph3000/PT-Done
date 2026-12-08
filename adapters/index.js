'use strict';
const contract = require('../core/adapter-contract');
const registry = new Map([
    ['redmine', require('./redmine')],
    ['wordpress', require('./wordpress')]
]);
const definitions = new Map([...registry].map(([id, Adapter]) => [id, contract.definition(id, Adapter)]));
function getDefinition(name) {
    if (!definitions.has(name)) throw contract.invalid('settings_incomplete');
    return definitions.get(name);
}
function createAdapter(settings, name = settings.adapter) {
    getDefinition(name);
    const Adapter = registry.get(name);
    const saved = Object.hasOwn(settings.adapters || {}, name) ? settings.adapters[name] : {};
    return new Adapter({ ...Adapter.defaultConfig(), ...saved });
}
function initialAdapter() { return registry.keys().next().value; }
function defaultConfigs() { const id = initialAdapter(); return { [id]: registry.get(id).defaultConfig() }; }
// Compatibility hooks for released v1.0.1 clients, not part of the new contract.
const legacy = new Map([['redmine', { install: require('./redmine/legacy'), uploadWithoutId: true }]]);
function installLegacySettings(router, fail) { for (const item of legacy.values()) item.install(router, fail); }
function allowsLegacyUpload(settings) { return legacy.get(settings.adapter)?.uploadWithoutId === true; }
function listAdapters() { return [...definitions.values()]; }
function publicSettings(settings) {
    const result = { adapter: settings.adapter, common: structuredClone(settings.common), upload: structuredClone(settings.upload), adapters: {} };
    for (const name of registry.keys()) {
        const d = getDefinition(name), cfg = structuredClone(createAdapter(settings,name).publicConfig());
        if (!contract.object(cfg)) throw new Error('Invalid public configuration');
        for (const f of d.fields) if (f.type === 'password') delete cfg[f.key];
        result.adapters[name] = cfg;
    }
    return result;
}
function submissionContext(settings) {
    const adapter = createAdapter(settings), d = getDefinition(settings.adapter);
    const ctx = contract.context(adapter.getSubmissionContext());
    return { adapter:{ id:d.id,name:d.name }, configured:adapter.isConfigured() && !(ctx.category?.required && !ctx.category.options.length), common:settings.common, upload:settings.upload, ...ctx };
}
module.exports = { createAdapter, publicSettings, initialAdapter, defaultConfigs, listAdapters, getDefinition, submissionContext, installLegacySettings, allowsLegacyUpload };
