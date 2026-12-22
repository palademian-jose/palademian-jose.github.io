# palademian-jose.github.io

Personal portfolio of Zwe Yan Naing. Plain HTML, CSS and a small script, served by GitHub Pages. No build step and no libraries.

The page is drawn as one request trace. Bars stream across the hero, and nine of them settle into the project trace as you scroll. Each project has its own layout, with two small drawings: 24 requests racing for one lock (Campus Swap) and 588 payments with one fraud (Fraud Scoring).

- `styles.css`: the finished page, without motion
- `motion.css`: everything that moves, only when the visitor's system welcomes motion
- `field.js`: the canvas behind the hero, the trace and the contact section
- `page.js`: the opening, menu, theme, race and other interactions

Four projects have a playground that runs in the page. Its code and data are fetched only when a visitor opens it:

- Trace Explorer: the real app, in a frame
- NHS Nearby Scotland and Docs RAG: the projects' own offline rules, ported to JavaScript (`play/nhs.js`, `play/docs.js`)
- LLM EvalOps: the CI gate with the example from its README (`play/gate.js`)

`node play/check.mjs <scotland-nhs-nearby> <docs-rag>` runs both ports on the projects' 262 test questions and compares them with the recorded results. `play/build-data.py` rebuilds the data files. NHS data: contains public sector information licensed under the Open Government Licence v3.0.

With reduced motion or without JavaScript, everything is visible and still. Fonts are Archivo and IBM Plex Mono, self-hosted under the SIL Open Font License (see `assets/fonts`).

Live: https://palademian-jose.github.io/

The Campus Swap screenshot shows sample listing photos from Wikimedia Commons. Authors and licences: https://github.com/palademian-jose/campus-swap/blob/main/web/e2e/photos/CREDITS.md
