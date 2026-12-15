# AUTONOMIQ Universal AI Studio

This branch adds the first integrated artifact/media layer to AI Builder. It is deliberately not deployed to production.

## Capabilities added in this branch

- Private workspace artifact metadata and Storage bucket migration.
- Authenticated upload endpoint for image, video, PDF, DOCX, XLSX, PPTX, CSV, TXT and JSON files (50 MB upload ceiling).
- Workspace artifact history with expiring signed download links.
- PDF and DOCX generation endpoint; generated documents are persisted in private Storage and artifact history.
- XLSX and CSV generation endpoint; generated spreadsheets are persisted.
- PPTX generation through the media-studio Edge Function.
- OpenAI image generation and reference-image editing.
- Replicate video generation with asynchronous job tracking and output persistence.
- Brave image search with source URLs, safe-search and selection/import flow.
- SSRF-aware web-image import that only downloads public HTTPS URLs and records source attribution.
- Inline masked provider-key form in AI Builder; API keys are submitted to the authenticated provider credential endpoint and stored in Supabase Vault, never in chat history.
- Workspace-scoped artifact ID resolution for Gmail attachments, Telegram media delivery, WhatsApp Cloud API media delivery and Google Drive upload.
- Workspace rate limits for media generation and image search.

## Provider connections

Connect these from AI Builder's secure provider form or Integrations → Model Providers:

| Provider | Credential requested | Purpose |
|---|---|---|
| OpenAI | OpenAI API key | Image generation and image editing |
| Replicate | Replicate API token | Video generation |
| Brave Search | Brave Search API key | Web image search |

Provider keys are validated and stored through the existing provider-credentials Edge Function in Supabase Vault. Do not add keys to chat prompts, source files, or NEXT_PUBLIC_* variables.

### Additional server configuration

- REPLICATE_VIDEO_MODEL_VERSION: required Replicate video generation model version ID. Choose a model/version enabled for the connected Replicate account.
- REPLICATE_VIDEO_ANALYSIS_MODEL_VERSION: optional Replicate model version that accepts a video URL and returns text analysis; needed for Analyze video on existing uploads.
- OPENAI_IMAGE_MODEL: optional; defaults to gpt-image-1.
- Existing APP_ORIGIN, SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY Edge Function secrets remain required.

## API routes

- POST /api/ai/uploads — multipart file upload.
- GET /api/ai/artifacts/history — list recent workspace artifacts.
- POST /api/ai/artifacts — PDF or DOCX generation.
- POST /api/ai/artifacts/spreadsheet — XLSX or CSV generation.
- POST /api/ai/artifacts/presentation — PPTX generation.
- POST /api/ai/media/generate — image generation, reference-image edit or video job creation.
- GET /api/ai/media/status?id=... — video status and output persistence.
- GET /api/ai/images/search?q=... — Brave image search.
- POST /api/ai/images/import — import selected web image with attribution.

## Deployment order (not performed)

1. Review and apply supabase/migrations/20261215090000_universal_artifacts.sql to a staging Supabase project.
2. Deploy media-studio Edge Function to staging with JWT verification enabled.
3. Set REPLICATE_VIDEO_MODEL_VERSION in the Edge Function secrets.
4. Connect OpenAI, Replicate and Brave keys through the secure provider form.
5. Run upload, generation, image-search, image-edit, signed-download, video-polling, Gmail attachment, Telegram media and Drive upload integration tests.
6. Run web typecheck, lint and production build.
7. Only after all checks pass, merge and deploy.

## Known gaps before calling this complete

- PDF/DOCX/XLSX/PPTX upload currently stores files and passes artifact references into workflow planning; full extraction/indexing for arbitrary uploaded documents is not yet implemented.
- Video generation depends on the selected Replicate model/version and needs a real provider account test; existing-video editing/transcoding is not yet implemented.
- WhatsApp Cloud API media delivery is implemented in the workflow worker for approved image, video, audio and document artifacts; it requires a connected WhatsApp integration and obeys per-media size limits.
- The AI Builder UI currently provides a direct attachment/media panel; final preview and send confirmation for every delivery channel still needs end-to-end QA.
- The artifact migration and media-studio function are not applied/deployed to the live project.
- No production deployment has been made from this branch.