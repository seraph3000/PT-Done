'use strict';

const RedmineAdapter = require('./client');

function invalid(message, code) {
    const error = new Error(message);
    error.status = 400;
    error.code = code;
    return error;
}

function normalizeUrl(value) {
    let url;
    try {
        url = new URL(String(value).trim());
    } catch {
        throw invalid('Redmine URLが正しくありません', 'invalid_url');
    }
    if (!['http:', 'https:'].includes(url.protocol) ||
        url.username || url.password || url.search || url.hash) {
        throw invalid('Redmine URLが正しくありません', 'invalid_url');
    }
    return url.href.replace(/\/+$/, '');
}

// Optional operator-controlled allowlist. Exact normalized base URLs, no wildcards.
function allowedUrl(value) {
    const url = normalizeUrl(value);
    const policy = process.env.REDMINE_ALLOWED_URLS;
    if (policy !== undefined && !policy.split(',').filter(v => v.trim()).map(normalizeUrl).includes(url)) {
        throw invalid('Redmine URL is not permitted by server policy', 'forbidden');
    }
    return url;
}

// 共通投稿インターフェースと既存のRedmine RESTクライアントを接続する。
// 保存形式とRESTクライアントの既存インターフェースは維持する。
class RedmineSubmissionAdapter {
    constructor(config = {}, Client = RedmineAdapter) {
        this.config = config;
        this.Client = Client;
    }

    static definition() {
        return { id: 'redmine', name: 'Redmine', checkConnection: true, fields: [
            { key: 'url', labelKey: 'url', group: 'connection', type: 'url', required: true, maxLength: 1024 },
            { key: 'api_key', labelKey: 'api_key', group: 'connection', type: 'password', required: true, maxLength: 1024, presenceKey: 'api_key_set', dependsOn: ['url'] },
            { key: 'project_id', labelKey: 'project', group: 'destination', type: 'select', required: true, optionsSource: 'remote', dependsOn: ['url', 'api_key'] },
            { key: 'tracker_id', labelKey: 'tracker', group: 'destination', type: 'select', required: true, optionsSource: 'remote', dependsOn: ['project_id'] },
            { key: 'include_gps', labelKey: 'include_gps', helpKey: 'gps_original_notice', group: 'destination', type: 'boolean' }
        ] };
    }

    static defaultConfig() {
        return { url: '', api_key: '', project_id: null, project_name: '', tracker_id: null, categories: [], include_gps: false };
    }

    publicConfig() {
        const { url, project_id, project_name, tracker_id, categories, include_gps, api_key } = this.config;
        return { url, project_id, project_name, tracker_id, categories: categories || [], include_gps: include_gps === true, api_key_set: Boolean(api_key) };
    }

    getSubmissionContext() {
        const options = this.getCategories();
        return { destination: { labelKey: 'project', name: this.config.project_name || '' },
            category: options.length ? { labelKey: 'category', required: true, options } : null,
            includeGps: this.config.include_gps === true };
    }

    async checkConnection(input = {}) {
        await new this.Client(this.connection(input)).testConnection();
    }

    async getFieldOptions(key, input = {}) {
        if (key === 'project_id') return (await this.getDestinations(input)).map(p => ({ value: String(p.id), label: p.name, ...(p.parent ? { parentValue: String(p.parent.id) } : {}) }));
        if (key === 'tracker_id') return (await this.getOptions(input)).trackers.map(t => ({ value: String(t.id), label: t.name }));
        throw invalid('Invalid field', 'invalid_field');
    }

    connection(input = {}) {
        const saved = this.config;
        const url = allowedUrl(input.url ?? saved.url);
        const key = typeof input.api_key === 'string' ? input.api_key.trim() : '';
        if (!key && (!saved.url || url !== normalizeUrl(saved.url))) {
            throw invalid('接続先を変更する場合はAPIキーを入力してください', 'key_for_new_url');
        }
        const api_key = key || saved.api_key;
        if (!api_key) throw invalid('APIキーを入力してください', 'key_required');
        return { url, api_key };
    }

    isConfigured() {
        const { url, api_key, project_id, tracker_id } = this.config;
        if (!(url && api_key && project_id && tracker_id)) return false;
        try { allowedUrl(url); return true; } catch { return false; }
    }

    getCategories() {
        return this.config.categories || [];
    }

    async getDestinations(input = {}) {
        const client = new this.Client(this.connection(input));
        await client.testConnection();
        const projects = await client.getProjects();
        return projects.map(project => ({
            id: project.id,
            name: project.name,
            identifier: project.identifier,
            parent: project.parent ? { id: project.parent.id } : null
        }));
    }

    async getOptions(input = {}) {
        const config = this.connection(input);
        const projectId = Number(input.project_id);
        if (!Number.isSafeInteger(projectId) || projectId <= 0) {
            throw invalid('プロジェクトを選択してください', 'select_project');
        }
        return new this.Client(config).getProjectOptions(projectId);
    }

    // 検証済みの設定値を返す。ファイル保存は共通設定APIの責務。
    async prepareSettings(input = {}) {
        const old = this.config;
        const config = this.connection(input);
        const projectId = Number(input.project_id ?? old.project_id);
        const trackerId = Number(input.tracker_id ?? old.tracker_id);
        if (!Number.isSafeInteger(projectId) || projectId <= 0 || !Number.isSafeInteger(trackerId) || trackerId <= 0) {
            throw invalid('プロジェクトとトラッカーを選択してください', 'select_project_tracker');
        }
        const client = new this.Client(config);
        await client.testConnection();
        const project = await client.getProjectOptions(projectId);
        const tracker = project.trackers.find(t => Number(t.id) === trackerId);
        if (!tracker) throw invalid('選択したトラッカーは使用できません', 'invalid_tracker');
        return {
            ...old,
            ...config,
            project_id: project.id,
            project_name: project.name,
            tracker_id: tracker.id,
            categories: project.categories || [],
            include_gps: (input.include_gps ?? old.include_gps) === true
        };
    }

    // files: [{ path, filename, contentType }], categoryId: 選択済みIDまたはnull
    // 共通処理からRedmineのuploads・issueオブジェクトを隠蔽する。
    async submit({ files, subject, description, categoryId = null }) {
        const client = new this.Client({ ...this.config, url: allowedUrl(this.config.url) });
        const uploads = [];
        for (const file of files) {
            uploads.push(await client.uploadFile(file.path, file.filename, file.contentType));
        }
        const issueData = {
            project_id: this.config.project_id,
            tracker_id: this.config.tracker_id,
            subject,
            description,
            uploads
        };
        if (categoryId !== null && categoryId !== undefined) {
            issueData.category_id = categoryId;
        }
        const issue = await client.createIssue(issueData);
        return { id: issue.id, subject: issue.subject, url: `${client.baseUrl}/issues/${issue.id}` };
    }
}

module.exports = RedmineSubmissionAdapter;
