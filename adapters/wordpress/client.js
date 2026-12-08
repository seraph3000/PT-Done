'use strict';
const fs = require('node:fs');

const validId = v => Number.isSafeInteger(v) && v > 0;
const safeUrl = value => {
    if (typeof value !== 'string' || !value) throw new Error('Invalid WordPress response URL');
    const u = new URL(value);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) throw new Error('Invalid WordPress response URL');
    return u.href;
};

class WordPressClient {
    constructor({ url, username, application_password }, fetcher = globalThis.fetch) {
        this.baseUrl = url;
        this.auth = 'Basic ' + Buffer.from(`${username}:${application_password}`, 'utf8').toString('base64');
        this.fetch = fetcher;
    }

    async request(endpoint, { method = 'GET', body, headers = {}, signal = AbortSignal.timeout(10000) } = {}) {
        const response = await this.fetch(`${this.baseUrl}/wp-json/${endpoint}`, {
            method, body, headers: { Accept: 'application/json', Authorization: this.auth, ...headers },
            redirect: 'error', signal
        });
        if (!response.ok) throw new Error(`WordPress API error: ${response.status}`);
        return { data: await response.json(), headers: response.headers };
    }

    async testConnection(status = 'draft') {
        const { data } = await this.request('wp/v2/users/me?context=edit&_fields=id,capabilities');
        if (!validId(data?.id) || data.capabilities?.edit_posts !== true || data.capabilities?.upload_files !== true ||
            (status === 'publish' && data.capabilities?.publish_posts !== true)) throw new Error('Insufficient WordPress permissions');
    }

    async siteName() {
        const { data } = await this.request('?_fields=name');
        if (typeof data?.name !== 'string') throw new Error('Invalid WordPress site response');
        return data.name || this.baseUrl;
    }

    async terms(kind) {
        if (!['categories', 'tags'].includes(kind)) throw new Error('Invalid taxonomy');
        const signal = AbortSignal.timeout(60000), result = [], seen = new Set();
        let totalPages;
        for (let page = 1; page <= 100; page++) {
            const { data, headers } = await this.request(`wp/v2/${kind}?per_page=100&page=${page}&orderby=id&order=asc&_fields=id,name,parent`, { signal });
            const raw = headers.get('x-wp-totalpages');
            const count = raw === null || !/^\d+$/.test(raw) ? NaN : Number(raw);
            if (!Number.isSafeInteger(count) || count < 0 || count > 100 || (totalPages !== undefined && count !== totalPages) || !Array.isArray(data) || data.length > 100 || (count === 0 && data.length) || (count > 0 && !data.length)) throw new Error('Invalid WordPress pagination');
            totalPages = count;
            for (const item of data) {
                if (!validId(item?.id) || typeof item.name !== 'string' || seen.has(item.id)) throw new Error('Invalid WordPress term');
                seen.add(item.id);
                result.push({ id: item.id, name: item.name, ...(validId(item.parent) ? { parent: item.parent } : {}) });
            }
            if (page >= totalPages) return result;
        }
        throw new Error('WordPress pagination limit exceeded');
    }

    async uploadFile(file) {
        // A file-backed Blob streams the unchanged temporary file. Do not buffer the whole image.
        const photo = await fs.openAsBlob(file.path, { type: file.contentType });
        const filename = String(file.filename).split(/[\\/]/).at(-1).replace(/[\x00-\x1f\x7f]/g, '_');
        if (!filename) throw new Error('Invalid filename');
        const body = new FormData();
        body.append('file', photo, filename);
        const { data } = await this.request('wp/v2/media', { method: 'POST', body, signal: AbortSignal.timeout(120000) });
        if (!validId(data?.id)) throw new Error('Invalid WordPress media response');
        return { id: data.id, url: safeUrl(data.source_url) };
    }

    async createPost(post) {
        const { data } = await this.request('wp/v2/posts', { method: 'POST', body: JSON.stringify(post), headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000) });
        if (!validId(data?.id) || data.status !== post.status) throw new Error('Unexpected WordPress post response');
        // A valid ID confirms creation even when the returned link is absent or invalid.
        let url = null;
        try { url = safeUrl(data.link); } catch {}
        return { id: data.id, subject: typeof data.title?.raw === 'string' ? data.title.raw : post.title, url };
    }
}
module.exports = WordPressClient;
