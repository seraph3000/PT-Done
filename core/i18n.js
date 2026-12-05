'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { resolveLanguage, translator } = require('../public/i18n');
const directory = path.join(__dirname, '..', 'public', 'locales');

function listLocales() {
    return fs.readdirSync(directory, { withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
        .map(entry => entry.name.slice(0, -5))
        .filter(code => {
            // ファイル名を言語タグとして制限し、パスとして入力を使わない。
            if (!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(code)) return false;
            try { return new Intl.Locale(code).baseName === code; }
            catch { return false; }
        }).sort();
}

function readLocale(code) {
    const data = JSON.parse(fs.readFileSync(path.join(directory, `${code}.json`), 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Invalid locale file');
    }
    return data;
}

function getTranslator(requested = 'ja') {
    const english = readLocale('en');
    const locale = resolveLanguage([requested], listLocales());
    if (locale === 'en') return { locale, t: translator(english) };
    try {
        return { locale, t: translator(english, readLocale(locale)) };
    } catch {
        return { locale: 'en', t: translator(english) };
    }
}

module.exports = { listLocales, getTranslator };
