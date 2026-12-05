'use strict';
const fs = require('node:fs');
const path = require('node:path');
const TMP_DIR = path.join(__dirname, '..', 'tmp');

// Run only on service startup, with exclusive ownership of this instance's tmp/.
// Never follow a symbolic link or delete arbitrary files/directories.
function cleanStaleUploads(dir = TMP_DIR) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!fs.lstatSync(dir).isDirectory()) throw new Error('Upload directory is not a real directory');
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory() && /^upload-[A-Za-z0-9]{6}$/.test(entry.name)) {
            fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true });
        }
    }
}
module.exports = { TMP_DIR, cleanStaleUploads };
