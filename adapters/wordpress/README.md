# WordPress adapter (validation implementation)

[日本語](README.ja.md)

An implementation of the PT-Done adapter contract, second edition revision 3. It requires no modifications to the shared UI, settings API, locale dictionaries, persistence or Redmine adapter. Only explicit registration in `adapters/index.js` is required. This is a reference implementation pending validation against an actual WordPress installation, not a claim of official support.

## Configuration

- Self-hosted WordPress 5.6 or later with Application Passwords and the `/wp-json/` REST API available. WordPress.com-specific OAuth, custom post types and `?rest_route=` installations are outside the scope.
- Enter the WordPress installation base URL, e.g. `https://example.test/blog`, before `/wp-json/`. HTTPS is required, except literal loopback HTTP (`127.0.0.1` / `[::1]`) for local testing. Redirects are rejected.
- Use an Application Password created in the WordPress user profile, not the ordinary login password. The user needs `edit_posts` and `upload_files`, plus `publish_posts` for direct publication. Destination-specific restrictions still apply.
- Select WordPress in settings, enter URL, username and Application Password, and test the connection. Optionally select existing tags (multiple allowed), choose draft or publish, configure GPS description inclusion and save. New tags are not created.
- The site name and categories are retrieved on save. Category selection on the submission page is optional; if omitted, WordPress chooses its default category. Save settings again to refresh cached taxonomy data.
- Draft is the default. Publication requires an explicit selection. **Uploaded media may be publicly accessible even when its post is a draft.** Disabling GPS in the description does not strip GPS from the original file. Check destination-side visibility and metadata processing before uploading sensitive originals.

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

Run `npm test` to exercise existing regression tests, the mock WordPress HTTP server, shared UI mock DOM and integration tests. Before declaring actual WordPress support, verify authentication, permissions, tags/categories, draft/publication, all four GPS cases, image and post rendering, and accepted formats on a dedicated test installation.

Official references: [Authentication](https://developer.wordpress.org/rest-api/using-the-rest-api/authentication/), [Media](https://developer.wordpress.org/rest-api/reference/media/), [Posts](https://developer.wordpress.org/rest-api/reference/posts/), [Pagination](https://developer.wordpress.org/rest-api/using-the-rest-api/pagination/).
