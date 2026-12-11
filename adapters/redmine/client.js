const fs = require('node:fs');

class RedmineAdapter {

    constructor(config) {
        this.baseUrl = config.url.replace(/\/+$/, '');
        this.apiKey = config.api_key;
    }

    // ==================================================
    // 共通APIリクエスト
    // ==================================================
    async request(endpoint, options = {}) {
        const response = await fetch(
            `${this.baseUrl}/${endpoint}`,
            {
                ...options,
                headers: {
                    'Accept': 'application/json',
                    'X-Redmine-API-Key': this.apiKey,
                    ...options.headers
                },
                redirect: 'error',
                signal: options.signal || AbortSignal.timeout(10000)
            }
        );

        if (!response.ok) {
            throw new Error(
                `Redmine API Error: ${response.status}`
            );
        }

        return response.json();
    }

    // ==================================================
    // 接続確認
    // ==================================================
    async testConnection() {
        const data = await this.request('users/current.json');

        return {
            id: data.user.id,
            login: data.user.login
        };
    }

    // ==================================================
    // プロジェクト一覧取得
    // ページネーション対応
    // ==================================================
    async getProjects() {
        const projects = [];
        const limit = 100;
        let offset = 0;
        let totalCount;

        const deadline = AbortSignal.timeout(60000);
        const seen = new Set();
        for (let page = 0; page < 100; page++) {
            deadline.throwIfAborted();
            const data = await this.request(
                `projects.json?limit=${limit}&offset=${offset}`,
                { signal: AbortSignal.any([deadline, AbortSignal.timeout(10000)]) }
            );

            if (!Array.isArray(data.projects) || data.projects.length > limit ||
                !Number.isSafeInteger(data.total_count) || data.total_count < 0 ||
                (totalCount !== undefined && data.total_count !== totalCount) ||
                offset + data.projects.length > data.total_count ||
                (data.projects.length === 0 && offset < data.total_count) ||
                (data.offset !== undefined && data.offset !== offset)) {
                throw new Error('Invalid Redmine pagination response');
            }
            totalCount = data.total_count;
            for (const project of data.projects) {
                if (!Number.isSafeInteger(project?.id) || seen.has(project.id)) {
                    throw new Error('Invalid or repeated Redmine project');
                }
                seen.add(project.id);
            }
            projects.push(...data.projects);
            offset += data.projects.length;

            if (offset === totalCount) {
                return projects;
            }
        }

        throw new Error('Redmine pagination limit exceeded');
    }

    // ==================================================
    // プロジェクト詳細取得
    // トラッカー・カテゴリを含む
    // ==================================================
    async getProjectOptions(projectId) {
        const data = await this.request(
            `projects/${encodeURIComponent(projectId)}.json` +
            '?include=trackers,issue_categories'
        );

        return {
            id: data.project.id,
            name: data.project.name,
            identifier: data.project.identifier,
            trackers: data.project.trackers || [],
            categories: data.project.issue_categories || []
        };
    }

    // ==================================================
    // ファイルアップロード
    // ==================================================
    async uploadFile(filePath, filename, contentType) {
        const stat = fs.statSync(filePath);

        const data = await this.request(
            `uploads.json?filename=${encodeURIComponent(filename)}`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/octet-stream',
                    'Content-Length': String(stat.size)
                },
                body: fs.createReadStream(filePath),
                duplex: 'half',
                signal: AbortSignal.timeout(120000)
            }
        );

        return {
            token: data.upload.token,
            filename: filename,
            content_type: contentType
        };
    }

    // ==================================================
    // チケット作成
    // ==================================================
    async createIssue(issue) {
        const data = await this.request(
            'issues.json',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ issue })
            }
        );

        return data.issue;
    }
}

module.exports = RedmineAdapter;
