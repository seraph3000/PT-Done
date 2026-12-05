'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, fixture } = require('../helpers/harness');

for (const [name, mode, expectedIssues] of [
    ['09 Unauthorized (401)', 401, 0],
    ['10 Forbidden (403)', 403, 0],
    ['11 Service unavailable (503)', 503, 0],
    ['12 Connection disconnected', 'disconnect', 0],
    ['13 Issue creation failed (422)', 422, 1]
]) {
    test(name, async t => {
        const h = await createHarness(t, { mode });
        const result = await h.upload({ files: [{ name: 'sample-exif.jpg', bytes: await fixture('sample-exif.jpg') }] });
        assert.equal(result.status, 502, JSON.stringify(result.body));
        assert.equal(result.body.error, 'Photo upload failed');
        assert.equal(result.body.error_code, 'upload_failed');
        assert.equal(h.mock.uploads.length, 1);
        assert.equal(h.mock.issues.length, expectedIssues);
    });
}
