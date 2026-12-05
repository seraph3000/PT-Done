'use strict';
const MAX_PREFIX_LENGTH = 239; // 255 minus '_' and YYYYMMDD_HHMMSS (16 UTF-16 units)
const MAX_FILE_SIZE_MB = 1024;
function validPrefix(value) {
    return typeof value === 'string' && value.length <= MAX_PREFIX_LENGTH && !/[\p{Cc}\p{Cf}]/u.test(value);
}
function uploadBytes(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    const size = Number(value);
    const bytes = Math.floor(size * 1024 * 1024);
    return Number.isFinite(size) && size <= MAX_FILE_SIZE_MB && Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null;
}
module.exports = { MAX_PREFIX_LENGTH, MAX_FILE_SIZE_MB, validPrefix, uploadBytes };
