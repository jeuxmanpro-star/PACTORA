# BG0 browser background-removal integration

PACTORA uses `@bg0/browser` (Apache License 2.0) as an optional, browser-local image segmentation engine.

- Upstream project: https://github.com/opencoredev/bg0
- Package: https://www.npmjs.com/package/@bg0/browser
- Version range used by PACTORA: `^0.1.2`
- Package source and distribution are licensed under Apache-2.0.
- The package downloads model weights at runtime; model weights are not bundled in PACTORA's JavaScript.
- The BiRefNet model exports identified by BG0's third-party notices are MIT-licensed. Their model repositories and pinned revisions are documented at https://github.com/opencoredev/bg0/blob/main/packages/browser/THIRD_PARTY_NOTICES.md.
- The package also documents its bundled HEIC decoder and LGPL/GPL source notices. PACTORA currently accepts PNG, JPEG and WebP in this integration, so the HEIC path is not exposed by the PACTORA UI.

The lightweight BiRefNet model is selected by default to avoid the much larger full model download. The first use requires a model download (approximately 94 MiB according to BG0's documentation); subsequent use may reuse the browser cache.

Important upstream limitation: BG0 documents a Transformers.js 4.3.0 queue-recovery patch that npm does not apply automatically. If a model initialization fails, a page reload may be required before retrying. This limitation must be revisited before declaring the integration production-hardened.

This notice is an attribution and dependency summary, not a substitute for the complete upstream license files and notices shipped with the installed package.
