'use strict';
const safeKey = k => typeof k === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(k) && !['constructor','prototype','__proto__'].includes(k);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const invalid = (code = 'invalid_field') => Object.assign(new Error('Invalid adapter input'), { status: 400, code });
const fail = () => { throw new Error('Invalid adapter definition'); };
function label(v) { return object(v) && (typeof v.labelKey === 'string' && v.labelKey.length || typeof v.label === 'string' && v.label.length); }
function options(list) {
    if (!Array.isArray(list)) fail();
    const seen = new Set();
    for (const o of list) {
        if (!object(o) || typeof o.value !== 'string' || !o.value || seen.has(o.value) || typeof o.label !== 'string' || (o.parentValue !== undefined && typeof o.parentValue !== 'string') || (o.labelKey !== undefined && typeof o.labelKey !== 'string')) fail();
        seen.add(o.value);
    }
    return list.map(({value,label,parentValue,labelKey}) => ({value,label,...(parentValue === undefined ? {} : {parentValue}),...(labelKey === undefined ? {} : {labelKey})}));
}
function definition(id, Adapter) {
    if (!safeKey(id) || !/^[a-z][a-z0-9-]*$/.test(id)) fail();
    const d = Adapter.definition();
    if (!object(d) || d.id !== id || typeof d.name !== 'string' || !d.name || !Array.isArray(d.fields) || (d.checkConnection !== undefined && typeof d.checkConnection !== 'boolean')) fail();
    for (const method of ['publicConfig','isConfigured','getSubmissionContext','prepareSettings','submit']) if (typeof Adapter.prototype[method] !== 'function') fail();
    if (typeof Adapter.defaultConfig !== 'function' || !object(Adapter.defaultConfig()) || (d.checkConnection && typeof Adapter.prototype.checkConnection !== 'function')) fail();
    const keys = new Set(), presence = new Set();
    const fields = d.fields.map(f => {
        if (!label(f) || !safeKey(f.key) || keys.has(f.key) || !['text','url','password','select','multiselect','boolean'].includes(f.type) || !['connection','destination'].includes(f.group) || (f.required !== undefined && typeof f.required !== 'boolean')) fail();
        keys.add(f.key);
        if (f.maxLength !== undefined && (!Number.isSafeInteger(f.maxLength) || f.maxLength < 1)) fail();
        if (f.type === 'password') { if (!safeKey(f.presenceKey) || presence.has(f.presenceKey)) fail(); presence.add(f.presenceKey); }
        const deps = f.dependsOn ?? [];
        if (!Array.isArray(deps) || new Set(deps).size !== deps.length || deps.some(k => !safeKey(k) || k === f.key || !keys.has(k))) fail(); // dependencies must precede field
        const select = ['select','multiselect'].includes(f.type);
        if (select && !['static','remote'].includes(f.optionsSource)) fail();
        if (select && f.optionsSource === 'remote' && typeof Adapter.prototype.getFieldOptions !== 'function') fail();
        const result = {};
        for (const key of ['key','labelKey','label','helpKey','help','group','type','required','maxLength','presenceKey','optionsSource']) if (Object.hasOwn(f,key)) { if (['labelKey','label','helpKey','help'].includes(key) && typeof f[key] !== 'string') fail(); result[key] = f[key]; }
        result.dependsOn = deps.slice();
        if (select && f.optionsSource === 'static') result.options = options(f.options);
        return result;
    });
    for (const k of presence) if (keys.has(k)) fail();
    const translations = {};
    const source = Adapter.translations?.() ?? {};
    if (!object(source)) fail();
    for (const [locale, dict] of Object.entries(source)) {
        if (!['en','ja','ko','zh-Hans','zh-Hant'].includes(locale) || !object(dict)) fail();
        translations[locale] = {};
        for (const [k,v] of Object.entries(dict)) { if (!k.startsWith(`adapter.${id}.`) || typeof v !== 'string') fail(); translations[locale][k] = v; }
    }
    return { id, name:d.name, checkConnection: d.checkConnection === true, fields, translations };
}
function validateInput(d, input, publicConfig = {}, { complete = false } = {}) {
    if (!object(input)) throw invalid();
    const fields = new Map(d.fields.map(f => [f.key,f]));
    for (const [key,v] of Object.entries(input)) {
        const f = fields.get(key); if (!f) throw invalid();
        if (f.type === 'boolean') { if (typeof v !== 'boolean') throw invalid(); }
        else if (f.type === 'multiselect') { if (!Array.isArray(v) || v.some(x => typeof x !== 'string' || !x) || new Set(v).size !== v.length) throw invalid(); }
        else if (f.type === 'select') { if (typeof v !== 'string' && !(Number.isSafeInteger(v))) throw invalid(); }
        else if (typeof v !== 'string' || v.length > (f.maxLength ?? 1024)) throw invalid();
        if (f.optionsSource === 'static') {
            const vals = f.type === 'multiselect' ? v : v === '' ? [] : [String(v)];
            if (vals.some(x => !f.options.some(o => o.value === x))) throw invalid();
        }
    }
    if (complete) for (const f of d.fields) {
        if (!f.required) continue;
        const v = Object.hasOwn(input,f.key) ? input[f.key] : publicConfig[f.key];
        if (f.type === 'password' && !v && publicConfig[f.presenceKey] === true) continue; // adapter validates identity
        if (v === undefined || v === null || v === '' || Array.isArray(v) && !v.length) throw invalid();
    }
    return input;
}
function context(raw) {
    if (!object(raw)) fail();
    let destination = null, category = null;
    const names = o => ({ ...(typeof o.labelKey === 'string' ? {labelKey:o.labelKey} : {}), ...(typeof o.label === 'string' ? {label:o.label} : {}) });
    if (raw.destination != null) { if (!label(raw.destination) || typeof raw.destination.name !== 'string') fail(); destination = {...names(raw.destination),name:raw.destination.name}; }
    if (raw.category != null) {
        const c = raw.category, seen = new Set();
        if (!label(c) || typeof c.required !== 'boolean' || !Array.isArray(c.options)) fail();
        const opts = c.options.map(o => { if (!object(o) || !(typeof o.id === 'string' && o.id || Number.isSafeInteger(o.id)) || seen.has(String(o.id)) || typeof o.name !== 'string') fail(); seen.add(String(o.id)); return {id:o.id,name:o.name}; });
        category = {...names(c),required:c.required,options:opts};
    }
    return {destination,category,includeGps:raw.includeGps === true};
}
module.exports = { definition, options, validateInput, context, invalid, object };
