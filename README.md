# ANDRO Construction + Projects

Official website for Andro Construction Limited, Auckland, New Zealand: https://andro.co.nz.

The site uses Astro, Cloudflare Workers and Decap CMS. Public pages cover construction, projects, company information, contact and the giveaway. Private administration and reporting routes have their own authentication.

## Development

Requires Node.js 22 or newer.

- `npm ci` — install pinned dependencies
- `npm run dev` — start local development
- `npm run build` — build the site and responsive images
- `npm run check` — build, type-check and run the Cloudflare deployment dry run

Editable page content lives in `content/`; original site images live in `public/images/`. Generated responsive images are build outputs.

See `docs/` for the content editor, reporting login, analytics and giveaway integration setup. Do not commit secrets or alter live giveaway terms without review.
