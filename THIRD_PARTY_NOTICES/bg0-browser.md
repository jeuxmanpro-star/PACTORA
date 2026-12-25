# BG0 browser background-removal integration

PACTORA uses `@bg0/browser` (Apache License 2.0) as an optional, browser-local image segmentation engine.

- Upstream project: https://github.com/opencoredev/bg0
- Package: https://www.npmjs.com/package/@bg0/browser
- Version range used by PACTORA: `^0.1.1`
- Package source and distribution are licensed under Apache-2.0.
- The package downloads model weights at runtime; model weights are not bundled in PACTORA's JavaScript.
- The BiRefNet model exports identified by BG0's third-party notices are MIT-licensed. Their model repositories and pinned revisions are documented at https://github.com/opencoredev/bg0/blob/main/packages/browser/THIRD_PARTY_NOTICES.md.
- The package also documents its bundled HEIC decoder and LGPL/GPL source notices. PACTORA currently accepts PNG, JPEG and WebP in this integration, so the HEIC path is not exposed by the PACTORA UI.

The published npm package currently used by PACTORA exposes the documented `quality` and progress options. The first use downloads the model assets selected by that package; subsequent use may reuse browser cache. The npm package version is older than the current upstream source tree, so model-size and hardware-selection details must not be assumed identical.

Important compatibility note: the latest upstream source documents a Transformers.js 4.3.0 queue-recovery patch that npm does not apply automatically. The published 0.1.1 package is used here to match the version available from npm; its runtime behavior and failure recovery must be verified in CI and on real browsers before declaring the integration production-hardened.

This notice is an attribution and dependency summary, not a substitute for the complete upstream license files and notices shipped with the installed package.
