const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'data.json');

// 初期設定
function defaultSettings() {
    return {
        adapter: 'redmine',

        common: {
            prefix: ''
        },

        upload: {
            max_files: 1,
            max_file_size_mb: 50
        },

        adapters: {
            redmine: {
                url: '',
                api_key: '',
                project_id: null,
                project_name: '',
                tracker_id: null,
                categories: []
            }
        }
    };
}

// 設定読み込み
function loadSettings() {
    try {
        return JSON.parse(
            fs.readFileSync(DATA_FILE, 'utf8')
        );
    } catch (error) {
        if (error.code === 'ENOENT') {
            return defaultSettings();
        }

        throw error;
    }
}

// 設定保存
function saveSettings(settings) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

    const tempFile = `${DATA_FILE}.${randomUUID()}.tmp`;

    try {
        fs.writeFileSync(
            tempFile,
            JSON.stringify(settings, null, 4),
            { encoding: 'utf8', mode: 0o600 }
        );

        fs.renameSync(tempFile, DATA_FILE);
    } finally {
        if (fs.existsSync(tempFile)) {
            fs.unlinkSync(tempFile);
        }
    }
}

module.exports = {
    defaultSettings,
    loadSettings,
    saveSettings
};