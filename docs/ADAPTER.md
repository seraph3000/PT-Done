# PT-Done Adapter Development Specification

English | [日本語](ADAPTER.ja.md)

- Scope: adapter refactoring implemented on 2026-12-05 (initial release preparation)
- Implemented destination: Redmine
- Implementation: Node.js / CommonJS

This document defines the interface for developers adding new submission destinations. Installation and end-user instructions are outside its scope. The implementation date is used because a release version has not yet been assigned.

## 1. Design principles

PT-Done is a dedicated photo submission application. Shared code handles file reception and validation, Exif/GPS extraction, subject and description generation, and configuration storage. Adapters handle destination-specific authentication, data conversion, and API calls.

- The initial release accepts one photo per submission and creates one record. Internally, `files` is an array to accommodate future multi-photo support.
- Transfer the original image without editing, compression, or resizing.
- Do not call the destination API directly from the browser. Adapters run on the server.
- Leave photo storage, management, editing, and deletion to the destination.

## 2. File layout and responsibilities

```text
PT-Done/
├── adapters/
│   ├── index.js               # Explicit registry, factory, public settings
│   ├── redmine-submission.js  # Redmine implementation of the shared contract
│   └── redmine.js             # Existing Redmine REST client
├── core/
│   ├── settings.js            # Configuration persistence
│   ├── exif.js                # Metadata, subject, and description generation
│   └── i18n.js                # Server-side translation
├── routes/
│   ├── settings.js            # Settings API
│   └── upload.js              # Reception, validation, adapter invocation
├── public/                    # Submission/settings UI and translations
├── data/data.json             # Server-side settings (excluded from Git)
├── tmp/                       # Temporary submission files
├── test-adapters.js
├── test-i18n.js
└── test-redmine-errors.js
```

```text
Browser → Express routes → adapters/index.js
                         → RedmineSubmissionAdapter
                           → RedmineAdapter → Redmine REST API
```

`redmine-submission.js` implements the shared contract. `redmine.js` is the REST transport layer. An adapter for another service does not need to inherit from the Redmine client.

## 3. Registration and instantiation

`adapters/index.js` registers implementation classes in a `Map`. The registration name must match both `adapter` and the corresponding key under `adapters` in the settings. There is no automatic discovery or dynamic plugin loading.

```javascript
const registry = new Map([
    ['redmine', require('./redmine-submission')]
    // Register additional implementations here.
]);
```

`createAdapter(settings, name = settings.adapter)` instantiates a registered class using `new Adapter(settings.adapters?.[name] || {})`. An unregistered name throws an Error with `status = 400` and `code = 'settings_incomplete'`. Configuration values are not used as `require()` paths.

Export each class through CommonJS `module.exports`. There is no abstract base class; the following method contract defines the interface. Instances are created during route processing, so do not assume that instance state persists across requests.

## 4. Configuration data

Current Redmine storage format (all values are examples):

```json
{
  "adapter": "redmine",
  "common": { "prefix": "Travel" },
  "upload": { "max_files": 1, "max_file_size_mb": 50 },
  "adapters": {
    "redmine": {
      "url": "https://example.test/redmine7",
      "api_key": "example-key",
      "project_id": 19,
      "project_name": "Travel",
      "tracker_id": 4,
      "categories": [{ "id": 8, "name": "Sightseeing" }]
    }
  }
}
```

| Field | Responsibility |
|---|---|
| `adapter` | Registered name of the active adapter |
| `common.prefix` | Subject prefix added by shared code (may be empty) |
| `upload.max_files` | Fixed at 1 in the initial release |
| `upload.max_file_size_mb` | Per-photo size limit; 1 MB = 1024 × 1024 bytes |
| `adapters.<name>` | Persisted adapter-specific configuration |

An adapter receives only its own configuration object. `routes/settings.js` and `core/settings.js` handle shared persistence. `prepareSettings()` returns a validated object and does not write the settings file directly.

`publicSettings(settings)` clones the settings and populates `adapters` with the `publicConfig()` results for registered adapters that have stored configuration. Unregistered adapter configurations are not exposed. Keep credentials out of shared fields and remove them in each adapter's `publicConfig()` implementation.

## 5. Shared adapter interface

| Method | Return value | Execution |
|---|---|---|
| `publicConfig()` | Public configuration object | Synchronous |
| `isConfigured()` | boolean | Synchronous |
| `getCategories()` | Category array | Synchronous |
| `getDestinations(input = {})` | Destination array | Async |
| `getOptions(input = {})` | Destination details | Async |
| `prepareSettings(input = {})` | Validated configuration for persistence | Async |
| `submit({ files, subject, description, categoryId })` | Normalized submission result | Async |

### 5.1 `publicConfig()`

Return a copy of the configuration that can be exposed to the browser. Never return credential values. Redmine removes `api_key` and returns `api_key_set: boolean` to indicate whether a key is stored. Remove any other confidential fields used by a new adapter. Do not mutate the stored configuration.

### 5.2 `isConfigured()`

Synchronously indicate whether the settings required for submission are present. This is not a network connectivity check. Redmine checks that `url`, `api_key`, `project_id`, and `tracker_id` are all truthy. If this returns `false`, the upload API returns HTTP 400.

### 5.3 `getCategories()`

Return cached categories. Do not make a remote API request for every ordinary submission.

```javascript
[{ id: 8, name: 'Sightseeing' }]
```

For destinations without categories, return `[]`. The current upload route compares IDs as strings. A category is required when the array is nonempty and may be omitted when it is empty. An unknown ID produces HTTP 400. Do not translate category IDs or names.

### 5.4 `getDestinations(input = {})`

Retrieve destinations using the current input or stored connection settings. Redmine checks authentication, retrieves projects, and normalizes them to the following array:

```javascript
[
    { id: 1, name: 'Travel', identifier: 'travel', parent: null },
    { id: 19, name: '2026', identifier: 'travel-2026', parent: { id: 1 } }
]
```

The current settings API wraps this in `{ projects: [...] }`. The frontend uses `parent.id` to build the hierarchy. A project with an inaccessible or absent parent is displayed at the root level.

### 5.5 `getOptions(input = {})`

Retrieve details for a selected destination. Redmine converts `input.project_id` to a number, validates it as a positive safe integer, and retrieves trackers and categories.

```javascript
{
    id: 19,
    name: '2026',
    identifier: 'travel-2026',
    trackers: [{ id: 4, name: 'TODO' }],
    categories: [{ id: 8, name: 'Sightseeing' }]
}
```

This detail format belongs to the Redmine implementation and current UI; it is not a universal schema for all services.

### 5.6 `prepareSettings(input = {})`

Use the submitted input and stored configuration to validate connectivity, permissions, and destination-specific selections, then return a new configuration object for persistence. Redmine checks authentication, retrieves project details, verifies the selected tracker belongs to the project's available trackers, and refreshes the project name and categories. On failure, throw an Error without overwriting the existing settings.

Redmine connection handling (`connection()`, an internal helper): accept HTTP/HTTPS URLs only, reject user information, query strings, and fragments, and remove trailing slashes. A blank API key preserves the saved key if the normalized URL is unchanged. Changing the URL requires a newly entered key. `connection()` is not part of the seven-method shared contract.

### 5.7 `submit({ files, subject, description, categoryId = null })`

Send the validated files to the destination and return one record result. There is no need to extract Exif or regenerate the subject.

Example input:

```javascript
{
    files: [
        { path: '/tmp/upload-example/photo', filename: 'photo.jpg', contentType: 'image/jpeg' }
    ],
    subject: 'Travel_20261205_123456',
    description: 'Date taken: 2026-12-05 12:34:56\nFile size: 3.12 MB',
    categoryId: 8
}
```

| Field | Description |
|---|---|
| `files` | Photo array; the current API accepts at most one file |
| `files[].path` | Temporary file path created by shared code (may have no extension) |
| `files[].filename` | Original file name |
| `files[].contentType` | MIME type verified using the file signature |
| `subject` | Subject generated by shared code |
| `description` | Description generated in the selected language, including available Exif/GPS data |
| `categoryId` | Validated category ID, or `null` when absent |

Successful return value:

```javascript
{ id: 101, subject: 'Travel_20261205_123456', url: 'https://example.test/redmine7/issues/101' }
```

`id` identifies the created destination record; `subject` is the resulting subject, and `url` links to the record. The current external API exposes `id` as `issue_id` for compatibility.

Do not resolve the Promise before submission is confirmed. The shared route removes temporary files in its `finally` block, so an adapter must not retain only a file path for later asynchronous processing. Adapters do not need to delete these files themselves. Shared code does not modify the original image.

## 6. Redmine reference implementation

`RedmineSubmissionAdapter.submit()` follows this sequence:

1. Instantiate the REST client from `redmine.js` using the stored configuration.
2. Pass each entry in `files` to `uploadFile(path, filename, contentType)` in order, collecting upload tokens (Redmine `POST /uploads.json`).
3. Build an issue payload containing `project_id`, `tracker_id`, `subject`, `description`, and `uploads`. Include `category_id` only when a category is present.
4. Call `createIssue(issueData)` (Redmine `POST /issues.json`).
5. Return the issue ID, subject, and record URL in the normalized result.

An upload failure prevents issue creation. An issue creation failure propagates as an exception. Revoking or deleting unused tokens already issued by Redmine and deduplicating retries are not part of the current shared contract.

The implementation uses the existing REST client's `testConnection()`, `getProjects()`, `getProjectOptions(projectId)`, `uploadFile(filePath, filename, contentType)`, and `createIssue(issue)` methods. The Redmine adapter constructor accepts an alternative client class as its second argument so unit tests can substitute the transport.

## 7. Express API integration

The paths below are internal Express paths, distinct from a reverse-proxy prefix such as `/post/`.

| HTTP | Path | Adapter call |
|---|---|---|
| GET | `/api/settings` | `publicSettings()` → `publicConfig()` |
| POST | `/api/settings/projects` | `getDestinations(req.body)` |
| POST | `/api/settings/project-options` | `getOptions(req.body)` |
| PUT | `/api/settings` | `prepareSettings(input.adapters[name])` → save → public settings |
| POST | `/api/upload` | `isConfigured()` → `getCategories()` → `submit()` |

Settings discovery POST requests use the currently stored `settings.adapter`. Only the PUT route can prioritize the adapter name supplied in the request. The settings API sets `Cache-Control: no-store`.

Submission uses `multipart/form-data` (`photos`, optional `category_id`, optional `locale`). Shared code validates the one-file limit, file size, extension and MIME type agreement, and category, then generates metadata before calling the adapter. Success returns HTTP 201.

```json
{"success":true,"issue_id":101,"subject":"Travel_20261205_123456","url":"https://example.test/redmine7/issues/101"}
```

## 8. Error handling and localization

For configuration input errors, throw an `Error` with `status = 400` and a translation key in `code`.

```javascript
const error = new Error('Invalid destination URL');
error.status = 400;
error.code = 'invalid_url';
throw error;
```

The settings route returns HTTP 400 with `{ error: error.message, error_code: error.code }` when `status === 400`. Other failures return HTTP 502 with `error_code: 'settings_failed'`. The upload route maps unregistered or unconfigured destinations to HTTP 400, and general adapter exceptions to HTTP 502 (`upload_failed`). It does not pass arbitrary HTTP status codes from adapters through to the caller.

| HTTP | Main upload error codes |
|---|---|
| 400 | `settings_incomplete`, `no_photo`, `invalid_category`, `category_required`, `too_many_files`, `invalid_upload` |
| 413 | `size_limit` |
| 415 | `unsupported_format` |
| 500 | `invalid_size_config` |
| 502 | `upload_failed` |

Existing API `error` messages are preserved for compatibility; the UI translates `error_code`. Settings error keys include `invalid_url`, `key_required`, `key_for_new_url`, `select_project`, `select_project_tracker`, and `invalid_tracker`.

Translations use shared keys in `public/locales/*.json`. Initial locales are `ja`, `en`, `zh-Hans`, `zh-Hant`, and `ko`. The browser's language preferences determine the selected locale, with English as the fallback for unsupported languages or missing translations. When an API client omits `locale`, the description remains Japanese for legacy compatibility. For new UI labels or error codes, update the English dictionary and the other locale files. Do not translate project or category names, file names, prefixes, or original Exif values.

Do not expose credentials in errors or logs. Adapters should detect timeouts and transport failures and reject with exceptions. Clearly distinguish confirmed success from failure.

## 9. Adding a new adapter

The following is a development procedure, not a completed implementation for another service.

1. Define the service's authentication, submission unit, image transfer mechanism, and mapping for subjects, descriptions, and categories.
2. Create `adapters/<name>-submission.js` as a CommonJS class implementing the seven methods in Section 5. Separate the REST client into another file if appropriate.
3. Add the adapter to the explicit registry in `adapters/index.js`. Use a consistent registration name and configuration key.
4. Extend default settings in `core/settings.js`, adapter selection and response formats in the settings API, and `public/settings.html` / `public/settings.js` and `public/index.html` / `public/app.js` for the new service. Add any necessary translation keys.
5. Test credential filtering in `publicConfig()`, configuration validation, successful submission, submission without categories, transport failure, and temporary file cleanup.
6. Verify settings persistence and browser submission against the actual destination, and rerun existing Redmine regression tests.

Minimal class skeleton (**illustrative and incomplete**):

```javascript
'use strict';

class ExampleSubmissionAdapter {
    constructor(config = {}) { this.config = config; }
    publicConfig() { throw new Error('Not implemented'); }
    isConfigured() { return false; }
    getCategories() { return []; }
    async getDestinations(input = {}) { throw new Error('Not implemented'); }
    async getOptions(input = {}) { throw new Error('Not implemented'); }
    async prepareSettings(input = {}) { throw new Error('Not implemented'); }
    async submit({ files, subject, description, categoryId = null }) {
        throw new Error('Not implemented');
    }
}

module.exports = ExampleSubmissionAdapter;
```

Example registration after completing the implementation:

```javascript
const registry = new Map([
    ['redmine', require('./redmine-submission')],
    ['example', require('./example-submission')]
]);
```

## 10. Testing

```bash
node --test test-adapters.js test-i18n.js
node test-redmine-errors.js /path/to/test-photo.jpg
```

Use a photo that is suitable for sharing as a test fixture. The latter test uses a mock Redmine server and does not change the production settings.

| Test | Coverage | Reported result |
|---|---|---|
| `test-adapters.js` | Explicit registration, credential filtering, settings and categories, destination listing, validation, submission payload, token ordering, and failure propagation (7 tests) | 7/7 PASS |
| `test-i18n.js` | Locale negotiation, translation keys and placeholders, HTML/JS key coverage, backend translation, mock DOM, and description generation | 6/6 PASS |
| `test-redmine-errors.js` | 401, 403, 503, connection reset, issue creation 422, and temporary file cleanup for each case | 5/5 PASS |

The 18 results above are from the user's local test logs after the refactoring. The mock multi-file test verifies internal array handling in the adapter; it does not imply that the public API supports multiple photos. Live Redmine settings persistence and submission after this refactoring have not been reported at the time of writing.

## 11. Current limitations and future extensions

- The seven backend methods are implemented, but registering an adapter does not automatically generate the UI for a new service.
- The submission and settings pages still reference Redmine-specific configuration. API names such as `projects`, `project-options`, and `issue_id` remain for compatibility.
- `getCapabilities()` for destination capability and size-limit discovery is not implemented. File size is configured in shared settings, and the file count is fixed at one.
- Dynamic adapter discovery, simultaneous submission to multiple services, generic settings forms, a separate plugin distribution contract, and retry deduplication are not implemented.
- Design adapter-specific UI and generic API contracts when a new destination is actually added. Do not treat future proposals as existing interfaces.

## 12. Implementation references

The current contract is defined by `adapters/index.js`, `adapters/redmine-submission.js`, `routes/settings.js`, `routes/upload.js`, and `test-adapters.js`. UI and localization details are based on the multilingual versions of `public/app.js`, `public/settings.js`, `core/i18n.js`, `core/exif.js`, and `public/locales/`. Code examples in this document are illustrative; independent modifications in the local repository have not been inspected.
