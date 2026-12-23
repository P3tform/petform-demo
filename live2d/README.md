# Live2D Lab (experiment/live2d)

This is an isolated, local-development companion renderer experiment alongside Petform's existing Character / Animations / Playground. It does **not** replace sprite projects or require modifying the published demo. The user can import an actual exported Cubism model, inspect authored motions and expressions, and test host-owned drag/release and gravity.

## Setup

1. Check out this branch; from the repository root run:

       npm ci --prefix live2d --ignore-scripts
       npm --prefix live2d run build

   This copies pinned PixiJS 6.5.10 and pixi-live2d-display 0.4.0 to the ignored local vendor directory. No third-party runtime scripts are loaded from a CDN by the lab.
2. Review the [Cubism SDK terms](https://www.live2d.com/en/sdk/license/). Download the [official Cubism SDK for Web](https://www.live2d.com/en/sdk/download/web/) and copy its `Core/live2dcubismcore.min.js` into `live2d/vendor/live2dcubismcore.min.js`. Use an authentic, compatible SDK/Core, and trusted Cubism 3/4-compatible model exports. Do not commit the Core binary or model artwork. The bridge targets Cubism 4; newer Cubism 5 features/exports are not guaranteed compatible.
3. From the repo root, serve locally:

       python3 -m http.server 8765 --bind 127.0.0.1

4. Open http://127.0.0.1:8765/ and choose **Live2D Lab** in the sidebar. Click Start runtime; choose a folder containing exactly one `.model3.json`, its `.moc3`, PNG atlas textures, expressions, motion files and any other references. Model paths must be local folder-relative without parent-directory traversal. Files stay in the browser, not on a server. The lab is intentionally disabled outside localhost.

## Try it

- Pick an authored motion or expression from the model's settings and play it.
- Move the cursor to look toward it (if the model implements focus parameters).
- Drag upward and release: the overlay computes gravity, floor contact and bounded bounce/squash. A click only plays an authored Tap/Touch motion if available.
- Choose an optional landing motion from the imported model's groups; it starts at floor contact, not at the beginning of the drop. With no landing motion, only the host transform/squash is applied.
- Drop from different allowed heights using the slider; reset returns to center. Existing sprite projects, their imports/exports and snap/peek remain unchanged.

## Rig assets and limits

A Photoshop PSD or editable .cmo3 is **not** a runtime model. Import the layered artwork into Cubism Editor, create ArtMeshes, parameters and deformers, then export `.moc3` + `.model3.json` + texture atlas + any motion files. Petform's separate experimental otter PSD can be imported into Cubism but is not bundled in this public branch. The lab does not generate Cubism models automatically.

This is a public source-code branch for **local development only**; Core and sample artwork are not distributed, no Pages deployment is configured for this branch, and no buy/release license is assumed. Before publishing an application that supports arbitrary creator models, review the [Expandable Applications agreement](https://www.live2d.com/en/sdk/license/expandable/) with Live2D.

## Tests

       npm --prefix live2d test

Tests cover model path/reference validation, missing assets, MOC headers, input size and gravity/floor-contact equations. Use a real licensed Core and a trusted exported model for final browser/render validation. The experimental renderer is intentionally kept separate from the existing Petform storage and generation workflows.

References: [pixi-live2d-display](https://github.com/guansss/pixi-live2d-display), [local file loading](https://guansss.github.io/pixi-live2d-display/additional/), [Cubism export](https://docs.live2d.com/en/cubism-editor-manual/export-moc3-motion3-files/).
