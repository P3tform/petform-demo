# PETFORM interactive prototype

A browser demo for the Interaction Prototype Design course submission.

## Preview

[Open the public demo](https://p3tform.github.io/petform-demo/)

Recommended: a desktop browser. No sign-in is required.

## Try it

1. Open Character and explore the sample character or import an image.
2. Open Animations to preview and edit frames. Use **稳定动画 · Stabilize animation** on an existing timeline to compare the original and adjusted motion. Choose a resting frame manually if needed, then apply or cancel. You can undo the change. Approve the edited animation before exporting a sprite sheet.
3. Open Playground to try interactions.
4. Save locally or download a JSON project backup / sprite PNG.

## Experimental Live2D branch

This branch adds a local-only [Live2D Lab](./live2d/README.md) with real Cubism model import, motion/expression playback and a host gravity playground. The sprite editor and public Pages deployment remain unchanged. Setup requires a separately downloaded official Cubism Core.

## Optional image generation

**Mochi and Local motion** work immediately without a login. Character uploads, basic background removal, playback, JSON projects and sprite downloads stay in the browser. This site does not build Windows applications.

**Connect AI** supports character generation, style copies, pose sheets and frame repair. Download the updated companion for the new style and background options. Existing pixel-art projects still work with the previous companion. Use the published [P3tform page](https://p3tform.github.io/petform-demo/) directly in desktop Chrome or Edge. The companion accepts requests from that origin only. Forks and local copies start in demo mode.

1. Install [Node.js 24 or later](https://nodejs.org/en/download). Download [petform-companion.mjs](./petform-companion.mjs) from the connection panel and open a terminal in its folder. No npm packages are required.
2. Choose a connection method.
   - **Codex CLI** uses your ChatGPT account. Install [Codex CLI](https://developers.openai.com/codex/cli/), run `codex login` and choose ChatGPT. Run `node petform-companion.mjs`. The companion checks login before each job. Image generation requires access on your plan. Codex keeps generated images in its local generated_images folder.
   - **OpenAI API** is billed separately. Run `node petform-companion.mjs --api`. Supply your API key at the hidden terminal prompt, or use an existing OPENAI_API_KEY environment variable. Keep keys out of browser inputs, URLs, command arguments and project files. Pairing checks configuration only. API permissions and billing are checked when generating.
3. Leave the terminal open. Enter only its latest 18-character pairing code in the matching mode and select Connect. Allow the browser's local network prompt for this site. Pairing does not generate an image.
4. Describe a character, confirm the request and inspect the result. Approve the original before generating an animation. A settled return can be aligned automatically when a surrounding effect changes size. Check jumps, pans and other intentional motion before approving. Recovery reuses the latest successfully processed sheet for the same character and action in this tab.
5. Disconnect from the header and press Ctrl+C in the terminal to stop the companion. Reloading the page or switching editors requires pairing again. The terminal prints a fresh code after each successful connection. A new pairing replaces the previous session. Sessions expire after an hour.

Only pair with a page you trust. A paired page can use your account for image jobs while connected. Generation sends descriptions and applicable references, poses or masks to OpenAI. Cancellation cannot guarantee a refund. No automatic retries. If the browser blocks pairing, check local network site permissions, keep the terminal running and verify port 43127 is free. Continue with local tools if unavailable.

## Source and publishing

This repository contains the editable source of the static interactive demo. Keep all files together. GitHub Pages can publish the main branch from / (root); no build command is needed. The .nojekyll file disables Jekyll processing.
