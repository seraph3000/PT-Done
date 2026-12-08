'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { resolveLanguage, translator } = require('../../public/i18n');
const { listLocales, getTranslator } = require('../../core/i18n');
const ROOT = path.resolve(__dirname, '../..');
const available = listLocales();
const base = ['ja', 'en', 'zh-Hans', 'zh-Hant', 'ko'];
const readLocale = code => JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'locales', `${code}.json`), 'utf8'));
const en = readLocale('en');
const source = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('initial languages and browser negotiation', () => {
    for (const code of base) assert.ok(available.includes(code));
    const cases = [
        [['ja-JP'], 'ja'], [['en-US'], 'en'], [['en-GB'], 'en'],
        [['zh-CN'], 'zh-Hans'], [['zh-SG'], 'zh-Hans'], [['zh'], 'zh-Hans'],
        [['zh-TW'], 'zh-Hant'], [['zh-HK'], 'zh-Hant'], [['zh-MO'], 'zh-Hant'],
        [['zh-Hant-CN'], 'zh-Hant'], [['zh-Hans-TW'], 'zh-Hans'],
        [['ko-KR'], 'ko'], [['fr-FR', 'ja-JP'], 'ja'], [['fr-FR'], 'en'],
        [['../ja'], 'en'], [[], 'en']
    ];
    for (const [preferences, expected] of cases) {
        assert.equal(resolveLanguage(preferences, base), expected, String(preferences));
    }
    assert.equal(resolveLanguage(['de-DE'], [...base, 'de']), 'de');
});

test('all initial translations have matching keys and placeholders', () => {
    const placeholders = value => [...value.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(m => m[1]).sort();
    for (const code of base) {
        const data = readLocale(code);
        assert.deepEqual(Object.keys(data).sort(), Object.keys(en).sort(), code);
        for (const [key, value] of Object.entries(data)) {
            assert.equal(typeof value, 'string', `${code}:${key}`);
            assert.ok(value.length, `${code}:${key}`);
            assert.deepEqual(placeholders(value), placeholders(en[key]), `${code}:${key}`);
        }
    }
    assert.equal(translator(en, { submit: 'Senden' })('submit'), 'Senden');
    assert.equal(translator(en, { submit: 'Senden' })('save'), en.save);
    assert.equal(translator(en)('title_example', { title: 'A{title}' }), 'Example: A{title}');
});

test('all static HTML labels and literal translation calls have keys', () => {
    for (const file of ['public/index.html', 'public/settings.html']) {
        for (const match of source(file).matchAll(/data-i18n(?:-[\w-]+)?="([\w_]+)"/g)) {
            assert.ok(Object.hasOwn(en, match[1]), `${file}:${match[1]}`);
        }
    }
    for (const file of ['public/app.js', 'public/settings.js', 'core/exif.js']) {
        for (const match of source(file).matchAll(/\b(?:t|line|addExifRow)\('([\w_]+)'/g)) {
            assert.ok(Object.hasOwn(en, match[1]), `${file}:${match[1]}`);
        }
    }
    const apiKeys = ['settings_incomplete','invalid_size_config','no_photo','invalid_category',
        'category_required','size_limit','unsupported_format','too_many_files','invalid_upload',
        'upload_failed','invalid_url','key_for_new_url','key_required','select_project',
        'select_project_tracker','invalid_max_size','invalid_prefix','invalid_tracker','settings_failed','forbidden'];
    for (const key of apiKeys) assert.ok(Object.hasOwn(en, key), key);
});

test('backend language selection preserves legacy Japanese and rejects unknown tags', () => {
    assert.equal(getTranslator().locale, 'ja');
    assert.equal(getTranslator('zh-TW').locale, 'zh-Hant');
    assert.equal(getTranslator('fr-FR').locale, 'en');
    assert.equal(getTranslator('../../data/data').locale, 'en');
    for (const code of base) assert.equal(getTranslator(code).t('gps_info'), readLocale(code).gps_info);
});

// Browserの言語リソース初期化のみを模擬DOMでテスト。実ブラウザは別途確認。
test('browser initialization applies translations and falls back to English', async () => {
    const js = source('public/i18n.js');
    for (const [prefs, expected, failList] of [
        [['ko-KR'], 'ko', false], [['zh-TW'], 'zh-Hant', false],
        [['fr-FR'], 'en', false], [['ja-JP'], 'en', true]
    ]) {
        const label = { dataset: { i18n: 'submit' }, textContent: '' };
        const alt = { getAttribute: () => 'photo_alt', setAttribute: (k, v) => { alt[k] = v; } };
        const document = { documentElement: {}, querySelectorAll: selector =>
            selector === '[data-i18n]' ? [label] : selector === '[data-i18n-alt]' ? [alt] : [] };
        const context = vm.createContext({ document, navigator: { languages: prefs },
            fetch: async url => {
                if (url === './api/locales') return { ok: !failList, json: async () => ({ locales: available }) };
                const code = url.split('/').pop().replace('.json', '');
                return { ok: true, json: async () => readLocale(code) };
            }
        });
        vm.runInContext(js, context);
        const result = await context.PTDLanguage.initialize();
        assert.equal(result.locale, expected);
        assert.equal(document.documentElement.lang, expected);
        assert.equal(label.textContent, readLocale(expected).submit);
        assert.equal(alt.alt, readLocale(expected).photo_alt);
    }
});

// exifrの返却値を模擬し、実際のcreateMetadataで言語別説明欄を検証。
// 実画像のExif解析・Redmine接続はこのテストの対象外。
test('metadata translation preserves subjects and source values', async () => {
    const file = path.join(ROOT, 'core', 'exif.js');
    const localRequire = createRequire(file);
    let mockExif = {
        DateTimeOriginal: new Date(2026, 0, 2, 3, 4, 5),
        Make: 'Example', Model: 'Camera', FNumber: 2, ExposureTime: 0.02,
        FocalLength: 5, ISO: 100, ExifImageWidth: 4096, ExifImageHeight: 2304,
        latitude: 0, longitude: 0, GPSAltitude: 12.5
    };
    const moduleObject = { exports: {} };
    vm.runInNewContext(source('core/exif.js'), {
        module: moduleObject, Date,
        require: name => name === 'exifr' ? { parse: async () => mockExif } : localRequire(name)
    });
    const { createMetadata } = moduleObject.exports;
    for (const locale of base) {
        const data = await createMetadata(__filename, 'TEST', { locale, includeGps: true });
        const { t } = getTranslator(locale);
        assert.equal(data.subject, 'TEST_20260102_030405');
        assert.ok(data.description.includes(`${t('capture_date')}: 2026-01-02 03:04:05`));
        assert.ok(data.description.includes(`${t('camera_label')}: Example Camera`));
        assert.ok(data.description.includes(`${t('latitude')}: 0.000000`));
        assert.ok(data.description.includes(`${t('altitude')}: 12.5 m`));
    }
    mockExif = {};
    assert.ok((await createMetadata(__filename)).description.startsWith('ファイル更新日時:'));
    assert.ok((await createMetadata(__filename, '', { locale: 'en', received: true })).description.startsWith('Submission time:'));
});

test('metadata normalizes untrusted camera text and rejects invalid numeric values', async () => {
    const file = path.join(ROOT, 'core', 'exif.js');
    const localRequire = createRequire(file);
    const moduleObject = { exports: {} };
    const fake = { Make: 'Test\nCamera <tag> [label] !image! https://example.test/', Model: 'X'.repeat(500), FNumber: Infinity, ExposureTime: '0.1', FocalLength: '<bad>', ISO: NaN, ExifImageWidth: '123', ExifImageHeight: 200, latitude: 91, longitude: 0 };
    vm.runInNewContext(source('core/exif.js'), { module: moduleObject, Date,
        require: name => name === 'exifr' ? { parse: async () => fake } : localRequire(name) });
    const result = await moduleObject.exports.createMetadata(__filename, '', { locale: 'en' });
    const { t } = getTranslator('en');
    const camera = result.description.split('\n').find(line => line.startsWith(`${t('camera_label')}:`));
    assert.match(camera, /Test Camera tag label image https example test/);
    assert.ok(!/[<>!\[\]\/]/.test(camera));
    assert.ok(camera.length <= t("camera_label").length + 2 + 256 * 2 + 1);
    assert.match(camera, /X{256}$/);
    assert.doesNotMatch(camera, /X{257}/);
    for (const key of ['camera_settings', 'resolution', 'latitude']) assert.ok(!result.description.includes(`${t(key)}:`));
});

test('GPS output uses all four policy combinations and recognizes zero coordinates', async () => {
    const file = path.join(ROOT,'core','exif.js'), localRequire = createRequire(file);
    let fake = {}; const m = {exports:{}};
    vm.runInNewContext(source('core/exif.js'),{module:m,Date,require:name=>name==='exifr'?{parse:async()=>fake}:localRequire(name)});
    const {createMetadata}=m.exports;
    for(const locale of base) for(const present of [false,true]) for(const includeGps of [false,true]) {
        fake=present?{latitude:0,longitude:0,GPSAltitude:12.5}:{};
        const {description}=await createMetadata(__filename,'',{locale,includeGps}); const {t}=getTranslator(locale);
        assert.equal(description.includes(`${t('latitude')}: 0.000000`),present&&includeGps);
        assert.equal(description.includes(t('gps_no_info')),!present&&includeGps);
    }
    fake={latitude:0,longitude:0}; assert.ok(!(await createMetadata(__filename)).description.includes(getTranslator('ja').t('latitude')));
});
