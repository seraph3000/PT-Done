const express = require('express');
const multer = require('multer');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createAdapter, submissionContext, allowsLegacyUpload } = require('../adapters');
const { loadSettings } = require('../core/settings');
const { createMetadata } = require('../core/exif');
const router = express.Router();
const { TMP_DIR } = require('../core/temp');
const { validPrefix, uploadBytes } = require('../core/limits');
const allowedTypes = {
    '.jpg': ['image/jpeg'], '.jpeg': ['image/jpeg'],
    '.png': ['image/png'], '.heic': ['image/heic', 'image/heif'],
    '.heif': ['image/heic', 'image/heif'], '.webp': ['image/webp'], '.avif': ['image/avif']
};

// 既存のerror文字列・HTTPステータスを維持し、翻訳用キーを追加。
function fail(res, status, error, error_code) {
    return res.status(status).json({ error, error_code });
}

router.post('/', async (req, res) => {
    let tempDir = null;
    try {
        const settings = loadSettings();
        const adapter = createAdapter(settings);
        const context = submissionContext(settings);
        if (!context.configured) {
            return fail(res, 400, 'Destination settings are incomplete', 'settings_incomplete');
        }
        const maxFiles = 1;
        const maxBytes = uploadBytes(settings.upload.max_file_size_mb);
        if (maxBytes === null) {
            return fail(res, 500, 'Invalid upload size configuration', 'invalid_size_config');
        }
        if (!validPrefix(settings.common.prefix)) return fail(res, 400, 'Invalid title prefix', 'invalid_prefix');
        await fs.mkdir(TMP_DIR, { recursive: true, mode: 0o700 });
        tempDir = await fs.mkdtemp(path.join(TMP_DIR, 'upload-'));
        const receive = multer({
            dest: tempDir,
            limits: {
                fileSize: maxBytes + 1, files: maxFiles,
                fields: 3, // category_id + locale + adapter
                fieldSize: 1024, parts: 5, fieldNestingDepth: 0, fieldArrayIndexLimit: 0
            }
        }).array('photos', maxFiles);
        await new Promise((resolve, reject) => {
            receive(req, res, error => error ? reject(error) : resolve());
        });
        if (Object.entries(req.body || {}).some(([key, value]) =>
            !['category_id', 'locale', 'adapter'].includes(key) || typeof value !== 'string')) {
            return fail(res, 400, 'Invalid upload fields', 'invalid_upload');
        }
        const files = req.files || [];
        if (!files.length) return fail(res, 400, 'No photo selected', 'no_photo');
        if (req.body.adapter !== undefined ? req.body.adapter !== settings.adapter : !allowsLegacyUpload(settings)) {
            return fail(res, 409, 'Destination changed. Reload the page.', 'adapter_changed');
        }
        const categories = context.category?.options || [];
        const categoryId = req.body.category_id;
        let category = null;
        if (categoryId) {
            category = categories.find(item => String(item.id) === String(categoryId));
            if (!category) return fail(res, 400, 'Invalid category', 'invalid_category');
        } else if (context.category?.required) {
            return fail(res, 400, 'Category is required', 'category_required');
        }
        const { fileTypeFromFile } = await import('file-type');
        for (const file of files) {
            if (file.size > maxBytes) return fail(res, 413, 'File size limit exceeded', 'size_limit');
            const ext = path.extname(file.originalname).toLowerCase();
            const detected = await fileTypeFromFile(file.path).catch(() => null);
            if (!Object.hasOwn(allowedTypes, ext) || !detected || !allowedTypes[ext].includes(detected.mime)) {
                return fail(res, 415, 'Unsupported image format', 'unsupported_format');
            }
            file.detectedMime = detected.mime;
        }
        // ブラウザが選んだ言語で説明欄を生成。旧APIは日本語のまま。
        const locale = typeof req.body.locale === 'string' ? req.body.locale : 'ja';
        const metadata = await createMetadata(files[0].path, settings.common.prefix, { locale, received: true, includeGps: context.includeGps });
        const result = await adapter.submit({
            files: files.map(file => ({
                path: file.path,
                filename: file.originalname,
                contentType: file.detectedMime
            })),
            subject: metadata.subject,
            description: metadata.description,
            categoryId: category ? category.id : null
        });
        let url = null;
        if (result.url != null) { try { const target = new URL(result.url); if (['http:', 'https:'].includes(target.protocol) && !target.username && !target.password) url = target.href; } catch {} }
        if (!(typeof result.id === 'string' && result.id || Number.isSafeInteger(result.id)) || typeof result.subject !== 'string') throw new Error('Invalid submission result');
        // issue_idは既存画面・APIクライアントとの互換性のため維持。
        res.status(201).json({ success: true, id: result.id, issue_id: result.id, subject: result.subject, url });
    } catch (error) {
        if (error instanceof multer.MulterError) {
            const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
            const code = error.code === 'LIMIT_FILE_SIZE' ? 'size_limit'
                : ['LIMIT_FILE_COUNT', 'LIMIT_UNEXPECTED_FILE'].includes(error.code) ? 'too_many_files' : 'invalid_upload';
            return fail(res, status, error.code, code);
        }
        if (error.status === 400 && error.code === 'settings_incomplete') {
            return fail(res, 400, 'Destination settings are incomplete', 'settings_incomplete');
        }
        console.error('Photo upload failed');
        return fail(res, 502, 'Photo upload failed', 'upload_failed');
    } finally {
        if (tempDir) {
            try { await fs.rm(tempDir, { recursive: true, force: true }); }
            catch (error) { console.error('Temporary file cleanup failed:', error.message); }
        }
    }
});
module.exports = router;
