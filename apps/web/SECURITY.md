# Frontend dependency security

- `package-lock.json` is committed and CI installs with `npm ci` for reproducible builds.
- PostCSS is pinned to patched `8.5.34` through npm overrides to resolve the reported PostCSS advisories without forcing a Next.js major upgrade.
- Frontend CI generates an audit report and fails if any npm vulnerability remains.
- Do not use `npm audit fix --force` as an automatic production upgrade; review major framework changes separately.
