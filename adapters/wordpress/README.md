# WordPress adapter

[日本語](README.ja.md)

An implementation of the PT-Done adapter contract, second edition revision 3. It requires no modifications to the shared UI, settings API, locale dictionaries, persistence or Redmine adapter. Only explicit registration in `adapters/index.js` is required. Live photo submission and draft creation have been verified on WordPress; this does not guarantee compatibility with every installation.

## Configuration

- Self-hosted WordPress 5.6 or later with Application Passwords and the `/wp-json/` REST API available. WordPress.com-specific OAuth, custom post types and `?rest_route=` installations are outside the scope.
- Enter the WordPress installation base URL, e.g. `https://example.test/blog`, before `/wp-json/`. HTTPS is required, except literal loopback HTTP (`127.0.0.1` / `[::1]`) for local testing. Redirects are rejected.
- Use an Application Password created in the WordPress user profile, not the ordinary login password. The user needs `edit_posts` and `upload_files`, plus `publish_posts` for direct publication. Destination-specific restrictions still apply.
- Select WordPress in settings, enter URL, username and Application Password, and test the connection. Optionally select existing tags (multiple allowed), choose draft or publish, configure GPS description inclusion and save. New tags are not created.
- The site name and categories are retrieved on save. Category selection on the submission page is optional; if omitted, WordPress chooses its default category. Save settings again to refresh cached taxonomy data.
- Draft is the default. Publication requires an explicit selection. **Uploaded media may be publicly accessible even when its post is a draft.** Disabling GPS in the description does not strip GPS from the original file. Check destination-side visibility and metadata processing before uploading sensitive originals.

## Creating an Application Password

1. Sign in normally to WordPress administration (`wp-admin`).
2. Open **Users → Profile** and find **Application Passwords**.
3. Enter a name such as `PT-Done` and add a new Application Password.
4. Copy the generated 24-character alphanumeric password into PT-Done's Application Password field. Use the same WordPress login username. The generated secret is shown only once; create a replacement if lost.
5. Check the connection, choose the required settings and save. Revoke the password in the WordPress profile when it is no longer needed.

## Switching and post status

Select WordPress in Settings, check the connection and save to activate it. To return to Redmine, select it and save. Adapter-specific settings are retained separately; title prefix and maximum upload size are shared. Change tags and post status in WordPress settings and save. They apply to subsequent submissions, not individual photo selections on the submission page.

Draft (the default) creates an unpublished article that can be edited and published later in WordPress administration. Saving Publish makes subsequent posts public. Switching the setting does not modify previous posts. Draft status does not guarantee private media.

## Troubleshooting

| Symptom | Check |
|---|---|
| Invalid settings | HTTPS base URL, no `/wp-json/` suffix, required fields |
| Connection check or save fails (502) | REST API availability, username, generated and valid Application Password, permissions, TLS certificate and redirects |
| WordPress returns `401 rest_not_logged_in` | Application Password issued and used instead of ordinary login password; Authorization header reaches WordPress |
| Submission fails | WordPress/PHP/hosting MIME and upload limits, permissions, any remaining media item |

To test REST authentication independently, use curl (`curl.exe` on Windows); enter the Application Password at the prompt, not on the command line:

```sh
curl -i --user "your-login" "https://example.test/blog/wp-json/wp/v2/users/me?context=edit&_fields=id,capabilities"
```

HTTP 200 confirms user authentication; also check the required capabilities. A 401 indicates failed authentication but does not uniquely identify its cause. WordPress **Tools → Site Health** can check Authorization header handling; a successful site-health check does not by itself establish remote client authentication. On a Lolipop-hosted WordPress installation using module-mode PHP, generating the previously missing Application Password resolved authentication, saving and submission without server configuration changes.

## Operation

The REST index supplies the site name; `users/me` verifies authentication and capabilities, and `categories` and `tags` supply taxonomy data. `POST /wp-json/wp/v2/media` transfers the original image as multipart, returning a media ID and URL. `POST /wp-json/wp/v2/posts` then creates a post containing the title, escaped description and image, featured media, tags, optional category and requested status. The result is normalized to the shared contract. Draft links may require WordPress authentication.

PT-Done does not edit the original image. WordPress may resize or convert it, create derivatives, process metadata or reject MIME types and sizes. Some PT-Done formats, including HEIC, may not be accepted by a particular installation. A media item can remain after post creation fails. Automatic deletion and retries are deliberately avoided to prevent deleting a potentially successful submission or duplicating it.

## Security

Credentials remain server-side and only their presence is exposed. Changing the base URL or username requires re-entering the Application Password. The optional administrator-controlled `WORDPRESS_ALLOWED_URLS` applies to connection checks, settings and submissions: comma-separated normalized exact URLs; explicitly empty denies all destinations. Example:

```dotenv
WORDPRESS_ALLOWED_URLS=https://example.test/blog
```

This policy does not pin DNS resolutions. Shared HTTP security and access control still apply. Taxonomy pagination is bounded at 100 pages, 100 records per page and 60 seconds per collection. Remote error bodies and credentials are not forwarded to the UI or logs.

## Validation

Run `npm test` to exercise existing regression tests, the mock WordPress HTTP server, shared UI mock DOM and integration tests. Immediately after adding WordPress, all 78 tests passed on AlmaLinux 9. The suite now contains 82 cases following shared UI and related fixes; a full rerun remains unverified. Live WordPress authentication, settings saves, photo draft creation and rendering were verified, as were adapter switching, saving and category retrieval on the deployment. Live publication mode, all GPS combinations, all image formats and other WordPress installations remain outside the completed live verification.

Official references: [Authentication](https://developer.wordpress.org/rest-api/using-the-rest-api/authentication/), [Media](https://developer.wordpress.org/rest-api/reference/media/), [Posts](https://developer.wordpress.org/rest-api/reference/posts/), [Pagination](https://developer.wordpress.org/rest-api/using-the-rest-api/pagination/).
