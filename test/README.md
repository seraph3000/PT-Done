# PT-Done test suite

[日本語](README.ja.md)

Run from the repository root after `npm ci`. No real destination, credentials,
personal photos, browser, or additional test packages are required.

```sh
npm test
npm run test:unit
npm run test:integration
```

The first command runs both suites (82 cases: 78 existing cases and four new regression cases). The last two commands run one suite. Tests return a non-zero
exit code if any assertion fails. The runner lists test files explicitly for
Windows and Linux compatibility.

## Layout

- `unit/`: adapter contracts, language negotiation/translation keys, actual Exif
  fixtures and isolated settings persistence.
- `integration/`: real Express upload/settings routes and Redmine REST transport
  against a local mock server. Tests cover valid image formats, exact byte
  preservation, category selection, metadata, limits, malformed uploads,
  connection failures, and temporary file cleanup.
- `helpers/`: loopback HTTP mock and isolated test harness.
- `fixtures/images/`: synthetic images and deliberate invalid inputs.
- `fixtures/fixture-adapter.js`: a test-only additional destination, registered only in an isolated test copy. No production registration or locale files.
- Generic adapter tests cover schema validation, a mock DOM exercising the real shared scripts, switching, and the four GPS policy combinations. The mock DOM is not a real browser or CSP test.

WordPress tests cover authentication, permissions, tags, categories, pagination, original image preservation, draft/publication, errors, and configuration and submission through the shared UI/API.

Security tests cover Host, mutation request headers, response headers, multipart fields, configuration limits, metadata, destination policy, pagination, and stale upload cleanup.

## Isolation

Each integration case uses a new temporary copy of the application source, a
fresh settings file, and a temporary upload directory. It uses the installed
`node_modules` through a symbolic link (a junction on Windows). No production
`.env`, `data/data.json`, or `tmp/` is copied or modified. All mock and API
listeners bind to `127.0.0.1` on automatically assigned ports. Tests use dummy
credentials, check requests at the mock, and clean up the test directory and
listeners when finished. No real issues or posts are created. Local loopback networking
and writable OS temporary storage are required.

The mocks are not actual Redmine or WordPress installations. It verifies the client-side HTTP
contract and error handling, not the compatibility of every destination version.
Expected error logs (401, 403, 503, connection reset, 422) are normal in error
cases. A test passes only when its assertions and cleanup checks pass.

## Fixtures

All valid fixtures are artificial 320 × 240 pixel illustrations generated for
this repository; no photographs or personal metadata were used. The Exif
fixtures contain the fictional camera `PT-Done Fixture Camera` and the fixed
capture time `2026:01:02 03:04:05`. `sample-gps.jpg` additionally contains
synthetic latitude 0, longitude 0 and altitude 12.5 m (not a real capture).

| File | Purpose |
|---|---|
| sample.jpg | JPEG without Exif |
| sample-exif.jpg | JPEG with Exif capture metadata |
| sample-gps.jpg | JPEG with synthetic GPS metadata |
| sample.png | PNG |
| sample.webp | WebP |
| sample.heic | HEVC image in HEIF container, heic major brand |
| sample.heif | HEVC image in HEIF container, mif1 major brand |
| sample.avif | AVIF |
| invalid.jpg | Text deliberately named as JPEG |
| empty.jpg | Zero-byte input |

Large input is generated in memory for the limit test. No large fixtures are
committed. The fixtures are checked by the actual application dependencies when
tests run. The HEIC and HEIF fixtures share the same encoded image but have
separate container brands; they are not merely files with renamed extensions.
Fixture authorship is original to this project; no third-party photos are
included. The PNG/JPEG/WebP/AVIF fixtures were decoded with Pillow, and both
HEIF-family fixtures were decoded with libheif during creation. No image
converter is needed to run the tests.

## What remains manual

Immediately after adding WordPress to revision 3, all 78 tests passed on AlmaLinux 9. Four regression cases were subsequently added for failed remote option retrieval, retries, prerequisite changes, and incomplete Redmine pagination. The 25 relevant unit tests, including the four new cases, passed on Node.js 22.16.0. A full rerun of all 82 cases after these fixes remains unverified. Live Redmine and WordPress photo submissions, WordPress draft creation, and adapter switching, saving and category retrieval on the deployment were verified. Live publication mode and exhaustive format/environment coverage remain unverified.

Browser display and camera capture, real smartphone GPS capture, actual Redmine
versions, real server configuration, proxy limits, and external access must be
checked separately. Signature-based file validation is not a full image decode
or malware scan. The Exif-free fallback test describes the current code (local
file mtime; received mode changes the label), not a browser lastModified feature.

