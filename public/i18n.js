'use strict';

// 言語選択と文字列展開はブラウザ・Node.js共通。
(function (root) {
    function resolveLanguage(preferences, available) {
        const lookup = new Map(available.map(code => [code.toLowerCase(), code]));
        for (const preference of preferences) {
            if (typeof preference !== 'string') continue;
            try {
                const locale = new Intl.Locale(preference);
                const likely = locale.maximize();
                const candidates = [locale.baseName];
                if (locale.script) candidates.push(`${locale.language}-${locale.script}`);
                if (likely.script) candidates.push(`${locale.language}-${likely.script}`);
                // RFC 4647風の段階的な照合。スクリプトの違いは混同しない。
                let tag = locale.baseName;
                while (tag.includes('-')) {
                    tag = tag.slice(0, tag.lastIndexOf('-'));
                    candidates.push(tag);
                }
                candidates.push(locale.language);
                for (const candidate of candidates) {
                    const match = lookup.get(candidate.toLowerCase());
                    if (match) return match;
                }
            } catch {
                // 不正な言語タグは無視。
            }
        }
        return lookup.get('en') || 'en';
    }

    function translator(english, selected = {}) {
        return (key, params = {}) => {
            const value = selected && Object.hasOwn(selected, key) && typeof selected[key] === 'string'
                ? selected[key]
                : Object.hasOwn(english, key) && typeof english[key] === 'string'
                    ? english[key] : key;
            return value.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name) =>
                Object.hasOwn(params, name) ? String(params[name]) : whole);
        };
    }

    const common = { resolveLanguage, translator };
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = common;
        return;
    }

    async function fetchJSON(url) {
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
    }

    async function initialize() {
        // 英語は必須リソース。言語一覧・個別翻訳が失敗しても英語で継続。
        const english = await fetchJSON('./locales/en.json');
        if (!english || typeof english !== 'object' || Array.isArray(english)) {
            throw new Error('Invalid English language resource');
        }
        let locale = 'en';
        let selected = english;
        try {
            const result = await fetchJSON('./api/locales');
            const preferences = navigator.languages?.length
                ? navigator.languages : [navigator.language];
            locale = resolveLanguage(preferences, result.locales);
            if (locale !== 'en') {
                selected = await fetchJSON(`./locales/${encodeURIComponent(locale)}.json`);
                if (!selected || typeof selected !== 'object' || Array.isArray(selected)) {
                    throw new Error('Invalid language resource');
                }
            }
        } catch {
            locale = 'en';
            selected = english;
        }
        const t = (key, params = {}, extra = {}) => {
            const base = translator(english, selected);
            if (Object.hasOwn(selected,key) || Object.hasOwn(english,key)) return base(key,params);
            return translator(extra.en || {}, extra[locale] || {})(key,params);
        };
        document.documentElement.lang = locale;
        for (const element of document.querySelectorAll('[data-i18n]')) {
            element.textContent = t(element.dataset.i18n);
        }
        for (const attribute of ['placeholder', 'alt', 'aria-label', 'title']) {
            for (const element of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
                element.setAttribute(attribute, t(element.getAttribute(`data-i18n-${attribute}`)));
            }
        }
        return { locale, t };
    }

    root.PTDLanguage = { ...common, initialize };
})(typeof globalThis !== 'undefined' ? globalThis : this);
