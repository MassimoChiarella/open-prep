# Security Policy

## Supported Version

Security fixes are applied to the latest code on the default branch and the latest published release.

## Reporting A Vulnerability

Use the repository's **Security** tab and **Report a vulnerability** action to send details privately. Do not disclose exploitable details in a public issue.

Include the affected route or file, reproduction steps, expected impact, browser and operating system, and any suggested mitigation. If private vulnerability reporting is not yet available, contact the repository owner through their GitHub profile before sharing technical details.

Reports involving local progress storage, content-pack parsing, service-worker behavior, dependency integrity, or unintended network transmission are in scope.

Conduct concerns are governed by the [Code of Conduct](CODE_OF_CONDUCT.md). It uses the repository's private Security intake with a `Conduct report:` title only as a confidential reporting channel; that does not classify the concern as a vulnerability.

## Dependency maintenance — 30 November 2026

The lockfile patches sharp to 0.35.5 (librsvg 2.63.2) and source-map-js to 1.2.2. A pinned `postcss-selector-parser` 7.1.6 override covers Tailwind 3/PostCSS-nested paths whose declared ranges still select the affected 6.x parser. Keep the override until those parents accept a patched release; selector compatibility, the production CSS build and browser checks must pass when changing it. See the [sharp](https://github.com/advisories/GHSA-wq5f-xc86-pv6w), [source-map](https://github.com/advisories/GHSA-68fv-2mgg-jv7q), and [selector-parser](https://github.com/advisories/GHSA-rj75-hqrm-r3gf) advisories.

The November lockfile refresh updates Next.js to 16.4.6, Vite to 6.4.6, Vitest and its mocker to 4.1.12, Zod to 4.6.7, and the affected lint glob dependency to minimatch 11.0.9. A clean install followed by `npm audit --audit-level=high` reported zero affected entries. Next.js serves Open Prep as a static export. Vite is used by tests and catalog generation. See the [Next.js security release](https://nextjs.org/blog/november-2026-security-release), [Vite advisory](https://github.com/advisories/GHSA-587h-7wmj-h5pm), and [Vitest advisory](https://github.com/advisories/GHSA-xp26-3454-mjgp).

GitHub withdrew [the braces advisory](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) on October 23. The earlier investigation is retained in the [October remediation ledger](AUDIT_REMEDIATION_2026_10_17.md). Treat build and lint configuration as executable input and keep deployment credentials out of unreviewed builds.
