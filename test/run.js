'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const suites = { unit: 'unit', integration: 'integration' };
const mode = process.argv[2] || 'all';
const selected = mode === 'all' ? Object.values(suites) : Object.hasOwn(suites, mode) ? [suites[mode]] : [];
if (!selected.length) {
    console.error('Usage: node test/run.js [all|unit|integration]');
    process.exitCode = 2;
} else {
    const files = selected.flatMap(dir => fs.readdirSync(path.join(__dirname, dir))
        .filter(name => name.endsWith('.test.js')).sort().map(name => path.join(__dirname, dir, name)));
    if (!files.length) throw new Error('No test files found');
    const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
    if (result.error) console.error(result.error);
    process.exitCode = result.status ?? 1;
}
