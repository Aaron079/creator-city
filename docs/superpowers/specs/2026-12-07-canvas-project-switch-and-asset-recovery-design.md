# Canvas project switching and asset recovery

## Goal

Let the signed-in owner switch among existing projects from the canvas and restore an expired image-node URL from its existing private asset record without generating new media.

## Design

- Add a compact switcher beside the canvas project title. It loads the same authenticated, owner-scoped list used by Project Center (`GET /api/projects?limit=50&sort=lastOpenedAt&scope=owned`). Choosing a project flushes the current local canvas snapshot and navigates to that project's canvas URL. The existing title-edit action remains intact.
- When an image/video URL fails and the node has a linked asset ID, use the existing authenticated `/api/assets/{assetId}/file` route as a display fallback. Keep the persisted node and asset records unchanged. Treat imported/uploaded assets without prompts as media recovery cases, not missing-generation-input cases.
- Preserve project ownership checks and existing canvas experience locks. No provider generation, asset upload, project reassignment, or database migration is part of this change.

## Acceptance

- The canvas switcher lists every owner-scoped project returned by the API, and selecting one opens its canvas.
- A stale image URL with a valid asset ID loads through the authenticated asset-file route; a missing prompt on an uploaded asset does not show a generation-input error.
- Nodes without an asset ID retain the existing recovery diagnosis.
- TypeScript, production build, and registered canvas experience checks pass.

Confirmed experience impact: additive only; no registered lock is moved, restyled, removed, or weakened.
