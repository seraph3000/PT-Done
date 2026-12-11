# PT-Done Adapter Development Specification

English | [日本語](ADAPTER.ja.md)

- Specification: Edition 2, revision 3 (2026-12-08)
- Target version: v1.0.1 (no product version change)
- Status: **implemented; basic live operation verified**.
- Included adapters: Redmine and WordPress.
- Implementation: Node.js / CommonJS

This document defines the shared contract for developers adding destinations. For the previously released v1.0.1 contract, see the [previous specification](https://github.com/seraph3000/PT-Done/blob/v1.0.1/docs/ADAPTER.md). The following describes the Edition 2 revision 3 contract.

## 1. Design principles

PT-Done is a shared frontend and dedicated photo submission foundation. Redmine is its first adapter, not a prerequisite of the application.

- Preserve Photo. Tap. Done. Each submission sends one photo and creates one destination record. Keep `files` as an internal array.
- Use shared submission and settings pages. Display the active adapter name on both pages and allow adapter selection on the settings page.
- Adapters own connection information, destination-specific settings, labels, options, dependencies, authentication, data conversion, and API communication.
- Do not introduce service-specific branches such as `adapter === 'redmine'` in shared UI, routes, or settings processing. Adding an adapter must not require changes to shared HTML, JavaScript, CSS, or shared translation dictionaries.
- Keep adapter additions and modifications within the respective adapter directory wherever possible. Minimize changes to the application itself, such as adding a registry entry; if a shared-foundation change is unavoidable, explain why and consider it separately. Reduce developer effort, learning costs, and maintenance burden. Do not require translation files or shared page changes.
- Shared code owns photo reception, format/size validation, Exif/GPS extraction, subject/description generation, temporary file management, settings persistence, and HTTP security. GPS inclusion in descriptions is controlled per adapter and defaults to OFF. It does not edit, compress, or resize originals or remove their Exif/GPS metadata.
- Never call destination APIs directly from the browser. Leave photo and record management, editing, and deletion to the destination.
- Only one destination is active at a time. Simultaneous submissions to multiple services and built-in user management are out of scope.

## 2. File layout and responsibilities

Implemented layout: one directory per adapter, with `index.js` as its entry point.

```text
PT-Done/
├── adapters/
│   ├── index.js               # Registry, factory, public settings
│   ├── redmine/
│   │   ├── index.js           # Shared contract implementation
│   │   └── client.js          # REST transport (if separated)
│   ├── wordpress/
│   │   ├── index.js
│   │   └── client.js
│   └── <id>/
│       └── index.js           # New adapter entry point
├── core/                     # Settings, schema validation, Exif, security, i18n
├── routes/                   # Shared APIs (legacy APIs in a compatibility layer)
├── public/                   # Shared pages and translations
├── data/data.json             # Server-side settings (excluded from Git)
├── tmp/                       # Dedicated temporary files
└── test/                      # Contract, adapter, and regression tests
```

| Shared foundation | Adapter |
|---|---|
| Render settings forms and handle input | Declare fields and dependencies |
| Validate input structure and persist settings | Authenticate and validate destination-specific values |
| Render submission page | Supply destination name, classification label and options |
| Receive photos and generate metadata | Convert data for the destination |
| Shared APIs and error handling | Communicate with APIs and normalize results |
| Shared locale dictionaries and resolution | Reference shared keys or supply English labels when needed |

## 3. Registration and instantiation

Keep the explicit `Map` registry in `adapters/index.js`.

```javascript
const registry = new Map([
    ['redmine', require('./redmine')],
    ['wordpress', require('./wordpress')]
    // Register additional adapters here.
]);
```

Use unique registration IDs matching `^[a-z][a-z0-9-]*$`. IDs must match the directory name, `adapter`, and `adapters.<name>` keys. Reject unsafe names such as `__proto__`, `prototype`, and `constructor`. Use `Map` and own-property checks. Never use configuration values as `require()` paths.

Examples: `redmine`, `wordpress`, `github-issues`. Use the official display name (Redmine, WordPress, etc.). Recommended class names are `RedmineAdapter`, `WordPressAdapter`, etc. Recommended external repository name: `pt-done-adapter-<id>`. Internal filenames and layout are flexible; `client.js` and a separate README are not mandatory.

Export classes through CommonJS. Static definitions and defaults must be available without network access. Validate definitions at registration. Give instances only their own stored settings; do not assume state persists across requests.

Reject unregistered IDs with HTTP 400. Redmine remains the default selection for a new installation, as a distribution default rather than special handling in UI or shared routes. Obtain default settings from the registered class's `defaultConfig()`.

## 4. Stored and public configuration

Retain the v1.0.1 `data.json` structure and Redmine's stored keys (example values):

```json
{
  "adapter": "redmine",
  "common": { "prefix": "Travel" },
  "upload": { "max_files": 1, "max_file_size_mb": 50 },
  "adapters": {
    "redmine": {
      "url": "https://example.test/redmine",
      "api_key": "example-key",
      "project_id": 19,
      "project_name": "Travel",
      "tracker_id": 4,
      "include_gps": false,
      "categories": [{ "id": 8, "name": "Sightseeing" }]
    }
  }
}
```

Prefix and size remain common settings when changing adapters. Retain settings for inactive adapters. Initialize unsaved registered adapters from their own defaults without persisting them until a successful save. Do not expose unregistered adapter settings or alter unrelated settings.

`publicConfig()` returns an explicitly allowlisted copy. Never return secrets; expose boolean presence flags such as `api_key_set` instead. Do not force an adapter's private storage schema on shared UI. Declare UI input keys and secret presence flags in the field definition (Section 5). Field and presence keys must not collide.

Only after `prepareSettings()` succeeds does shared code atomically persist the active adapter and settings. Connection checks, option requests, and changing the selection in the UI do not persist changes. No mandatory migration step is required for v1.0.1 settings. However, a missing `include_gps` is interpreted as OFF; explicitly enable it in settings to retain the previous behavior of including GPS in descriptions.

## 5. Declarative settings UI

### 5.1 Adapter definition

`static definition()` returns a JSON-serializable definition. This Redmine example does not impose `project_id` or `tracker_id` as universal field names.

```json
{
  "id": "redmine",
  "name": "Redmine",
  "checkConnection": true,
  "fields": [
    { "key": "url", "labelKey": "url", "group": "connection", "type": "url", "required": true, "maxLength": 1024 },
    { "key": "api_key", "labelKey": "api_key", "group": "connection", "type": "password", "required": true, "presenceKey": "api_key_set", "maxLength": 1024, "dependsOn": ["url"] },
    { "key": "project_id", "labelKey": "project", "group": "destination", "type": "select", "required": true, "optionsSource": "remote", "dependsOn": ["url", "api_key"] },
    { "key": "tracker_id", "labelKey": "tracker", "group": "destination", "type": "select", "required": true, "optionsSource": "remote", "dependsOn": ["project_id"] },
    { "key": "include_gps", "labelKey": "include_gps", "helpKey": "gps_original_notice", "group": "destination", "type": "boolean" }
  ]
}
```

| Attribute | Contract |
|---|---|
| `id`, `name` | Registry ID and display name |
| `checkConnection` | Whether to show a connection-check button |
| `fields` | Fields in display order (may be empty) |
| `key` | Input/storage key |
| `labelKey`, `label` | Shared translation key or English display text; provide at least one, and a `label` fallback for a custom key |
| `helpKey`, `help` | Optional explanatory text: translation key or English text |
| `group` | `connection` or `destination`; shared UI grouping, not service concepts |
| `type` | `text`, `url`, `password`, `select`, `multiselect`, `boolean` |
| `required` | Required input, with saved-secret handling for password fields |
| `maxLength` | Positive integer limit in UTF-16 code units for text-like fields |
| `presenceKey` | Required boolean presence flag name for `password` fields |
| `optionsSource` | Required for selection fields: `static` or `remote` |
| `options` | Required for `static` selection fields |
| `dependsOn` | Array of prerequisite field keys; each prerequisite must precede the dependent field in `fields` declaration order. Omitted means no dependencies |

Implement only allowlisted types. Do not accept arbitrary HTML, CSS, JavaScript, or API URLs in definitions. At registration validate keys, translations, types, options, and dependencies; reject duplicates, unknown types, missing references, cycles, and unsafe property names. No adapter translation files are required (Section 8). Render `boolean` as a checkbox and accept only JSON booleans; unchecked `false` is a valid value.

### 5.2 Options

Use `{ value: string, label: string, parentValue?: string, labelKey?: string }`. `label` is display text or a translation fallback; `labelKey` translates fixed choices; `parentValue` optionally describes a hierarchy.

```json
[
  { "value": "1", "label": "Travel" },
  { "value": "19", "label": "2026", "parentValue": "1" }
]
```

The adapter converts values to destination-specific types. Shared UI treats values as strings and sends `multiselect` values as duplicate-free string arrays. Option values must be nonempty and unique. Display missing parents at the root; safely resolve or reject cyclic parent links. Display remote names as text without translating them.

Retrieve dynamic choices through `getFieldOptions(fieldKey, input)`. Accept only the selected registered adapter and a declared remote field. Do not let clients choose arbitrary methods or endpoint URLs (the destination URL input itself is validated by the adapter's allowlist policy).

### 5.3 UI behavior

1. Load registered adapters and public settings. Initially select the saved active adapter.
2. Generate adapter-specific fields from its definition. Never restore secret values; show only whether they are stored.
3. Show common settings (subject prefix, maximum attachment size) separately from adapter-specific fields.
4. Where defined, check the connection using current inputs and retrieve remote options whose prerequisites are satisfied. Disable saving while any such remote field is unloaded, whether required or optional. Omit unloaded fields from requests; distinguish them from loaded fields with an explicitly empty selection. Retain saved or edited selections across retries under unchanged prerequisites, restoring only values still available after successful retrieval. Discard pending selections when prerequisites change.
5. When a prerequisite changes, invalidate transitive dependent values and options. Handle secret inputs and saved-secret presence correctly when the destination changes. Restore previous values only if still present in refreshed choices. Discard asynchronous responses that no longer match the selected adapter and inputs.
6. On save, send common settings and selected adapter inputs for server validation. If saving fails, preserve the previously active adapter and stored settings.

Shared code validates declared types, required fields, lengths, allowed keys, and selection value shapes. The adapter revalidates authentication, destination policy, dynamic option membership, and validity. Do not rely on client-side options or required indicators for server validation.

## 6. Shared adapter interface

| Method | Return value | Execution |
|---|---|---|
| `static definition()` | Declarative definition (Section 5) | Sync |
| `static defaultConfig()` | Initial stored configuration | Sync |
| `static translations()` | Optional additional adapter translations | Sync, optional (empty dictionary if absent) |
| `publicConfig()` | Safe public configuration | Sync |
| `isConfigured()` | boolean | Sync |
| `getSubmissionContext()` | Submission page information (Section 7) | Sync |
| `checkConnection(input = {})` | No value required on success; throw on failure | Async, required when enabled |
| `getFieldOptions(fieldKey, input = {})` | Options array (Section 5.2) | Async, required for remote fields |
| `prepareSettings(input = {})` | New validated configuration for persistence | Async |
| `submit({ files, subject, description, categoryId })` | Normalized submission result | Async |

`isConfigured()` checks stored settings and current operator policy; it does not perform a network connectivity check. `checkConnection()` verifies connectivity and authentication with current inputs, but does not guarantee a future successful submission.

`prepareSettings()` validates connectivity, membership and consistency, refreshes cached data, and returns an object for persistence. It does not write files. The adapter controls when a blank secret may reuse saved credentials (e.g. when the URL and username are unchanged). Never send old credentials to a different authentication target.

`getDestinations()`, legacy `getOptions()`, and `getCategories()` belong to v1.0.1. They are no longer mandatory shared methods. They may remain as internal Redmine helpers or for legacy API compatibility.

### 6.1 Submission input and result

Retain the existing `submit()` input and result.

```javascript
{
    files: [{ path: '/tmp/upload-example/photo', filename: 'photo.jpg', contentType: 'image/jpeg' }],
    subject: 'Travel_20261205_123456',
    description: 'Date taken: 2026-12-05 12:34:56\nFile size: 3.12 MB',
    categoryId: 8
}
```

`files[].path` is a validated temporary file (possibly without an extension), `filename` is its original name, and `contentType` is signature-verified. `categoryId` has the original type of the classification ID returned by the adapter, or `null` when absent. Safely convert the generated subject and description into the destination's format. The description already reflects the GPS inclusion policy; do not extract or append GPS again. Validate destination-specific subject limits and formatting in the adapter and return an explicit error when necessary.

```javascript
{ id: 101, subject: 'Travel_20261205_123456', url: 'https://example.test/redmine/issues/101' }
```

`id` identifies a created record (string or number), `subject` is its resulting title, and `url` is an HTTP/HTTPS reference URL, or `null` when unavailable. Return only after the record is confirmed. A successful submission does not require a reference link. Never report an external API failure as success. Shared cleanup deletes files in `finally`; retaining a temporary path for later reading is not allowed.

## 7. Submission page and shared APIs

### 7.1 Submission page

Display the saved active adapter name and destination name. Render a Redmine project, WordPress blog name, or another destination using adapter-provided information.

Example Redmine `getSubmissionContext()` (no secrets or network access):

```json
{
  "destination": { "labelKey": "project", "name": "Travel" },
  "includeGps": false,
  "category": {
    "labelKey": "category",
    "required": true,
    "options": [{ "id": 8, "name": "Sightseeing" }]
  }
}
```

`destination` or `category` is `null` when not applicable. Shared code adds the adapter ID, name, `isConfigured()` result, and common settings. Read classification choices from saved data without remote lookups on every submission. Validate classification IDs for uniqueness after string conversion. Distinguish absent, optional, and required classification; pass `null` for an omitted optional/absent selection. Reject submission as incomplete configuration if a required classification has no choices.

Destination and classification labels follow the same shared-key or English-text rule as settings fields. `includeGps` is a boolean derived by the adapter from persisted settings; absence means `false`. It controls only GPS inclusion in descriptions, not the original file (Section 8).

Preserve shared camera/file selection, preview, clock, prefix, submit button, and result presentation. Do not add a dynamic per-submission form: normally fix destination-specific types and tags in initial settings. The classification label may vary by service.

### 7.2 Shared API

All paths are internal Express paths, not proxy prefixes such as `/post/`.

| HTTP | Path | Contract |
|---|---|---|
| GET | `/api/adapters` | Registered definitions and translations (no secrets) |
| GET | `/api/settings` | Common and registered adapters' public settings (retain existing outer shape) |
| POST | `/api/settings/check-connection` | `{ adapter, input }` → `checkConnection(input)`; success `{ success: true }` |
| POST | `/api/settings/field-options` | `{ adapter, field, input }` → `getFieldOptions(field, input)`; `{ options: [...] }` |
| PUT | `/api/settings` | Validate and save existing `{ adapter, common, upload, adapters: { [adapter]: input } }` shape |
| GET | `/api/submission-context` | `{ adapter: { id, name }, configured, common, upload, destination, category, includeGps }` |
| POST | `/api/upload` | Existing multipart reception, shared validation, `submit()` |

`GET /api/adapters` returns `{ adapters: [{ ...definition, translations }] }`. Use an empty dictionary when no translations are supplied. Public settings for unsaved registered adapters may be generated from defaults. Never return secret values. Settings and submission context responses use `Cache-Control: no-store`.

For connection checks and option requests, explicitly select the registered adapter named in the request, independently of the saved active adapter. Change the active adapter only after a successful PUT. Submit only to the saved active adapter. New UI includes `adapter` in multipart; reject an ID that differs from the saved active ID with HTTP 409 and ask the user to reload settings. This is not arbitrary destination selection. See Section 11 for legacy requests omitting the ID. Full concurrency control for changes within the same adapter is outside this scope; the single-trust-domain deployment assumption remains.

Allow only `photos`, `category_id`, `locale`, and new UI `adapter` in multipart. Limits are three text fields, one file and five parts. Reject duplicate, nested, and unknown fields. Validate classification against the active adapter's `getSubmissionContext()`. Success is HTTP 201.

```json
{"success":true,"id":101,"issue_id":101,"subject":"Travel_20261205_123456","url":"https://example.test/redmine/issues/101"}
```

New UI uses `id`; retain `issue_id` as a legacy alias. Shared success messages are service-independent. Allow only HTTP/HTTPS reference URLs and retain safe link attributes.

## 8. Errors, localization, and security

For configuration input errors, throw `Error` with `status = 400` and an allowed translation key in `code`. Keep the shared `{ error, error_code }` shape. Fall back to a safe shared error for unknown keys. Transport errors map to HTTP 502, oversized files to 413, unsupported formats to 415, incomplete settings to 400 or existing internal configuration error 500. Do not pass arbitrary external HTTP statuses or sensitive error bodies through. Never log credentials.

Centralize shared strings and cross-service terms in `public/locales/` for the five locales (`ja`, `en`, `zh-Hans`, `zh-Hant`, `ko`). Common terms include `url`, `username`, `password`, `api_key`, `application_password`, `project`, `tracker`, `blog`, `repository`, `category`, `tag`, `title`, `status`, `draft`, `publish`, `include_gps`, and `gps_original_notice`. Reuse existing keys where possible.

Adapter developers only need to reference shared keys. For an unavailable term, supply an English `label` / `help` directly. Additional translations are optional; do not require five translation files or changes to the shared dictionary for an adapter PR. Implement `static translations()` only when providing extra translations, restricted to `adapter.<id>.*`; never override shared dictionaries. Resolve the selected locale first, then English, then the English fallback text. Unknown error keys fall back to a safe shared error. Normally do not translate adapter names, external destination/classification names, filenames, prefixes, or Exif values. Retain all five existing locales.

Use text rendering and declarative DOM construction for all pages; prohibit HTML injection or arbitrary script execution through external names, translations, and errors. Retain v1.0.1 Host validation, `X-PT-Done: 1`, Fetch Metadata checks, CSP, MIME validation, multipart restrictions, 239 UTF-16 code-unit prefix limit, 1024 MiB configuration limit, Exif normalization, new directory/file permissions of 0700/0600, and temporary file cleanup. Do not silently change existing directory permissions.

Each adapter validates destination URLs, credential reuse, timeouts, redirect refusal, pagination bounds, and destination formatting. Retain `REDMINE_ALLOWED_URLS` and provide equivalent operator-controlled destination restrictions for additional adapters. Keep the single-trust-domain deployment model, with authentication at the proxy. See [security deployment guide](SECURITY.md).

### GPS inclusion in descriptions and original images

- Shared code extracts GPS and generates descriptions. The adapter decides whether GPS is included in the description. A supporting adapter declares a boolean setting (e.g. `include_gps`) that can be changed through settings. An adapter without support omits the field and returns `false` or omits `includeGps`.
- Default OFF for all adapters, including existing configurations without a saved value. Include coordinates only for explicit `true`. The shared upload route obtains `getSubmissionContext()` from the same persisted settings snapshot and passes the policy into description generation. Submission parameters cannot override it. Do not append coordinates to the body, title, or other generated text when OFF.
- Turning GPS inclusion OFF does not remove Exif/GPS embedded in the original. Show this distinction in settings help text. Transfer originals unchanged; PT-Done does not strip, compress, resize or convert images. Metadata removal and image management at the destination are the destination's responsibility and are not guaranteed by PT-Done.
- GPS inclusion and publication status are separate settings, persisted per adapter.

#### GPS inclusion decision table

| Valid GPS coordinates in Exif | Setting | Description output |
|---|---|---|
| Present | ON | Include GPS coordinates |
| Present | OFF | Omit the GPS field entirely |
| Absent | ON | Include “No GPS information” |
| Absent | OFF | Omit the GPS field entirely |

When OFF, do not output “No GPS information” either. When ON, an image without a valid latitude/longitude pair is treated as having no GPS information. Retain existing type, finite-value, and range validation; valid coordinates (0, 0) count as present. Use a shared locale string for “No GPS information” (reuse an existing key or introduce a shared key such as `gps_no_info`). Adapter-specific translation files are not required. The original attachment remains unchanged in all four cases.

## 9. Implementation examples and adding adapters

### 9.1 Redmine and WordPress mapping examples

| Concept | Redmine | WordPress |
|---|---|---|
| Connection | URL and API key | Site URL, username, Application Password |
| Destination display | Project name | Site/blog name |
| Specific settings | Project and tracker | Post status, tags as needed |
| Submission classification | Category | Category (or adapter-defined classification) |
| Subject and description | Issue subject and description | Post title and body |
| Attachment | Upload token | Media ID |
| Result | Issue ID and URL | Post ID and URL |

Trackers and tags are not semantically identical. Do not make destination selection, type, or tags universally required; declare only fields needed by the adapter. For a WordPress adapter targeting one site, a project-like selector is unnecessary: return the blog name obtained during configuration for display on the submission page.

Redmine retains its REST client. Translate project retrieval into options for `project_id`, and tracker retrieval into options for `tracker_id`. Retain the upload → token → issue creation sequence.

WordPress uses media upload → media ID → post creation. The photo is inserted in the body and assigned as featured media. Draft is the default; publication requires explicit selection. Existing tags support multiple selection; category selection is optional at submission. See the [WordPress adapter guide](../adapters/wordpress/README.md) for Application Password setup, image restrictions, and media visibility.

Adding WordPress required only `adapters/wordpress/` and its registry entry in `adapters/index.js` (apart from tests and documentation). No changes to the shared UI, API, settings persistence, shared locales, or Redmine adapter were needed.

### 9.2 Adding a new adapter

1. Define destination authentication, submission unit, image transfer, settings, classification, and publication scope.
2. Add the adapter class in `adapters/<id>/index.js` and implement Sections 5–8. A separate transport client and additional translations are optional; shared keys or English display text are sufficient.
3. Add it to the explicit registry in `adapters/index.js`.
4. Verify adapter unit tests, shared contract tests, integration tests with a mock service, and real browser submissions against the destination.
5. Provide adapter-specific setup and operational guidance and submit a PR.

**Acceptance requires that adding a new service does not require changes to shared UI, API, settings processing, or shared locales.** Keep adapter additions and modifications within the respective directory wherever possible, minimizing application changes beyond registry entries and necessary tests. If a genuinely new input type is needed, explain why and propose an extension to the shared contract separately instead of introducing a service-specific branch.

## 10. Testing and acceptance criteria

```bash
npm ci --engine-strict
npm test
```

Retain coverage of the v1.0.1 suite (60 cases: 25 unit, 35 integration) as regression tests. Update invocation methods when the contract changes without deleting the verification coverage. Integration tests use actual `createApp()`. See the [test guide](../test/README.md).

Additional verification:

- Existing `data.json` supports Redmine settings load/save and submission without losing specific settings.
- The same shared UI and APIs support at least Redmine and a materially different second adapter (WordPress; a test fixture is also used).
- Shared UI contains no adapter-ID branches. Specific forms, optional/absent classification, multiselect, hierarchies, adapter name and destination display work from definitions.
- Correct handling of unsaved adapter connection checks, switching, failed saves, dependency changes, delayed responses, and submissions from an outdated page.
- Reject unregistered IDs, invalid definitions, undeclared fields, invalid choices, unsafe secret reuse/disclosure, HTML injection, and disallowed URLs.
- Retain verification of existing image formats, Exif/GPS, submission result, HTTP security, temporary cleanup, and localization. Test all four conditions in the Section 8 GPS decision table. Verify that OFF (including old configurations and unsupported adapters) omits the entire GPS field, ON with absent coordinates uses the shared localized “No GPS information” message, and valid (0, 0) coordinates are not treated as absent. Verify original image hashes match in all cases and submission parameters cannot override GPS policy.
- Verify an adapter with no translation files can configure and submit using shared locales and English fallback text without changes to shared dictionaries or service-specific page edits.
- Review the second adapter’s change set and verify that no service-specific changes are required outside its directory, registry entry, and necessary tests and documentation.
- Run automated tests on Windows and AlmaLinux, and real-browser checks of CSP, settings, photo submission, and proxy access.

Immediately after adding WordPress to revision 3, all 78 automated tests passed on AlmaLinux 9. Four regression cases were subsequently added for failed remote option retrieval, retries, prerequisite changes, and incomplete Redmine pagination, bringing the suite to 82 cases. The 25 relevant unit tests, including the four new cases, passed on Node.js 22.16.0. A full rerun of all 82 cases after these fixes remains unverified. Live Redmine and WordPress photo submissions, WordPress draft creation, and adapter switching, saving, and category retrieval on the deployment were verified. Live publication mode and all image formats have not been verified; distinguish live checks from mock coverage.

## 11. v1.0.1 compatibility and exclusions

- Retain the existing Redmine storage format, basic installation layout, one-photo/one-record behavior, default 50 MiB limit, and security controls. GPS inclusion in descriptions defaults to OFF (intentional behavior change).
- Isolate legacy `POST /api/settings/projects` and `POST /api/settings/project-options` as Redmine compatibility endpoints. Reject them when Redmine is not active. Shared settings UI does not use them. Keep the outer shape and public keys of legacy GET/PUT settings, and retain the `issue_id` result alias.
- Accept legacy multipart requests omitting `adapter` only while Redmine is active. New UI always sends the ID. Isolate service-specific compatibility logic from shared code.
- Do not add dynamic plugin loading, simultaneous submission to multiple services, arbitrary per-submission forms, independent plugin distribution contracts, multiple photos, record management, or retry deduplication in this revision.
- Automatic discovery of supported formats and size limits through `getCapabilities()` is not a mandatory part of this revision. Adapters validate and document their own limits as needed.

## 12. Implementation and verification scope

Directory-based adapters, declarative forms, dependent options, shared locales with optional extra translations, default-OFF GPS inclusion, and the shared submission context are implemented. `include_gps` / `includeGps`, multiselect, legacy API compatibility, and WordPress draft defaults are also implemented. The product version and specification edition are managed separately.

Implementation references: the revision 3 shared foundation update and WordPress adapter update. Live verification scope is listed in Section 10.

## Appendix A. Adapter naming examples (reference)

These examples follow the naming rules in Section 3. This is neither a supported-service list nor a development roadmap, and it does not guarantee operation. Redmine and WordPress are included. Feasibility depends on each service’s API availability, authentication, terms of use, image submission capabilities, and other requirements; feasibility has not been verified for this table. Developers may freely add other services following the naming rules.

| Target system | Adapter ID / directory name | Category |
|---|---|---|
| Redmine | `redmine` | Issue tracking |
| Backlog | `backlog` | Issue tracking |
| Jira Cloud | `jira-cloud` | Issue tracking |
| Jira Data Center | `jira-dc` | Issue tracking |
| GitHub Issues | `github-issues` | Issue tracking |
| GitLab Issues | `gitlab-issues` | Issue tracking |
| Trac | `trac` | Issue tracking |
| MantisBT | `mantisbt` | Issue tracking |
| Trello | `trello` | Task management |
| Asana | `asana` | Task management |
| WordPress | `wordpress` | CMS / blogging |
| Drupal | `drupal` | CMS |
| Ghost | `ghost` | CMS / blogging |
| Blogger | `blogger` | Blogging |
| Movable Type | `movable-type` | CMS / blogging |
| Notion | `notion` | Information management |
| Nextcloud | `nextcloud` | File management |
| ownCloud | `owncloud` | File management |
| Immich | `immich` | Photo management |
| PhotoPrism | `photoprism` | Photo management |
| Google Drive | `google-drive` | File management |
| OneDrive | `onedrive` | File management |
| Dropbox | `dropbox` | File management |
| Discord | `discord` | Communication |
| Slack | `slack` | Communication |
| Microsoft Teams | `microsoft-teams` | Communication |
| Reddit | `reddit` | Social / discussion |
| Mastodon | `mastodon` | Social |
| Bluesky | `bluesky` | Social |
| Custom REST API | `custom-rest` | General purpose |

| Item | Naming convention | Example |
|---|---|---|
| Adapter ID | Lowercase letters, digits, hyphens (starts with a letter) | `github-issues` |
| Directory | Same as ID | `adapters/github-issues/` |
| Entry point | Fixed | `index.js` |
| Class name | PascalCase (recommended) | `GitHubIssuesAdapter` |
| External repository | `pt-done-adapter-<id>` (recommended) | `pt-done-adapter-github-issues` |
| Display name | Official service name | GitHub Issues |
