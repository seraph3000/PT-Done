'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { FIXTURES } = require('../helpers/harness');
const { extractExif, createMetadata } = require('../../core/exif');
const { getTranslator } = require('../../core/i18n');

const file = name => path.join(FIXTURES, name);

test('actual JPEG Exif contains synthetic camera and capture date', async () => {
    const exif = await extractExif(file('sample-exif.jpg'));
    assert.equal(exif.Make, 'PT-Done');
    assert.equal(exif.Model, 'Fixture Camera');
    assert.ok(exif.DateTimeOriginal instanceof Date);
    assert.equal(exif.ExifImageWidth, 320);
    assert.equal(exif.ExifImageHeight, 240);
    assert.equal(exif.FNumber, 2);
    assert.equal(exif.ISO, 100);
    const result = await createMetadata(file('sample-exif.jpg'), 'TEST');
    assert.equal(result.subject, 'TEST_20260102_030405');
    assert.match(result.description, /320x240/);
    assert.match(result.description, /1\/50秒/);
});

test('actual GPS tags and all initial locales preserve fixture values', async () => {
    for (const locale of ['ja', 'en', 'zh-Hans', 'zh-Hant', 'ko']) {
        const result = await createMetadata(file('sample-gps.jpg'), '', { locale, includeGps: true });
        const { t } = getTranslator(locale);
        assert.equal(result.subject, '20260102_030405');
        assert.equal(result.exif.latitude, 0);
        assert.equal(result.exif.longitude, 0);
        assert.equal(result.exif.GPSAltitude, 12.5);
        assert.ok(result.description.includes(`${t('latitude')}: 0.000000`));
        assert.ok(result.description.includes(`${t('longitude')}: 0.000000`));
        assert.ok(result.description.includes(`${t('altitude')}: 12.5 m`));
    }
});

test('Exif-free JPEG uses file mtime; received mode changes label only', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pt-done-exif-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const photo = path.join(root, 'sample.jpg');
    await fs.copyFile(file('sample.jpg'), photo);
    const date = new Date(2026, 0, 2, 3, 4, 5);
    await fs.utimes(photo, date, date);
    const result = await createMetadata(photo, '', { locale: 'en' });
    assert.equal(result.exif.DateTimeOriginal, undefined);
    assert.equal(result.subject, '20260102_030405');
    assert.ok(result.description.startsWith(`${getTranslator('en').t('file_modified')}:`));
    const received = await createMetadata(photo, 'TEST', { locale: 'en', received: true });
    assert.equal(received.subject, 'TEST_20260102_030405');
    assert.ok(received.description.startsWith(`${getTranslator('en').t('received_date')}:`));
});

test('empty and invalid fixtures do not crash Exif extraction', async () => {
    for (const name of ['invalid.jpg', 'empty.jpg']) assert.deepEqual(await extractExif(file(name)), {});
});
