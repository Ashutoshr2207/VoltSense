# VoltSense Performance Optimization Plan

> [!IMPORTANT]
> **Status** — The first implementation batch is verified by automated tests. The 50% source reduction target and browser verification remain open.

This plan covers the frontend, backend, and ML service on the `voltsense` branch. Follow [AGENTS.md](../AGENTS.md) and preserve public API and database contracts, authentication behavior, pipeline visibility, and ML feature and approval rules. Use existing dependencies. Keep production inference disabled until the existing gates pass and explicit deployment approval is given.

## Implementation results

| Measure | Baseline | Verified result |
| :--- | ---: | ---: |
| Frontend entry JavaScript | 1,462.72 kB (416.45 kB gzipped, previously recorded) | 184.20 kB (58.09 kB gzipped) |
| Median parse time for 10,000 synthetic CSV rows, 20 timed runs per version after warm-up | 51.2 ms | 49.6 ms |
| Physical application source lines using the Section 5 scope | 15,912 | 15,813 (99 removed, 0.62%) |

- Pages load on navigation. The charging map, spreadsheet reader, assistant body, and 3D battery scene load separately. The dashboard and data ingestion show loading or saved processing state, and the upload panel uses the active poll instead of starting its own. The 3D scene pauses offscreen or in a hidden document. The 3D chunk still measures 570.07 kB minified and 146.12 kB gzipped.
- Dataset consumers share concurrent reads in the same session. Vehicle detail starts prediction and dataset requests together. The backend consolidates header parsing within `parseBuffer`, narrows internal queries, and sends only the cycle, capacity, and optional row battery ID to FastAPI. Thirteen distinct repository CSV fixtures plus XLS and XLSX fixtures produced identical parser results before and after.
- The ML service requires an explicitly configured approved manifest and preserves the existing response fields. Missing or unapproved models produce `MODEL_UNAVAILABLE`. No trained artifacts or evaluation splits changed. The full ML test suite passed with local fixtures.
- Backend `npm test` passed all 127 tests with the real ML journey enabled. Frontend `npm run test:smoke -- --no-cache` passed all 47 tests with the real upload integration enabled. Both integrations used disposable MongoDB and local FastAPI. ML `python -B -m pytest -p no:cacheprovider tests --tb=short` passed all 74 tests. Frontend `npm run build` passed. The local preview and served landing page returned HTTP 200. Browser interactions remain unverified.
- The evidence-dependent work remains open, including a persistent vehicle detail cache, production query plans and index changes, edge compression, reuse of an upload parse across pipeline runs, and ML manifest caching or startup pre-warming. The verified cuts leave 7,857 more lines to reach the 50% target. Further removals need evidence of unused code or equivalent behavior.

## 1. Recommended order

| Priority | Work | Advance when |
| :--- | :--- | :--- |
| First | Record baselines, split frontend bundles, and remove duplicate vehicle data requests | Initial transfer size and request counts improve, and loading, retry, and session behavior pass regression checks |
| In parallel | Audit the codebase against the 50% reduction target and identify independently verifiable removal batches | Each batch has a named replacement or evidence that the code is unused, plus a net line count and behavior checks |
| Next | Reduce redundant status polling, narrow internal database reads, and tune the CSV hot path | Outputs and progress states match the baseline, and measurements show gains |
| Conditional | Reuse parsed upload data, add indexes, compress responses, and trim the internal ML payload | Each proposal has evidence of a benefit and passes its compatibility checks |
| ML | Confirm the approval baseline before manifest caching or startup pre-warming | Unapproved and revoked releases produce the documented unavailable response under the deployment configuration |

## 2. Frontend

### Load code when the user needs it

- The existing `frontend/dist` contains one entry JavaScript bundle of roughly 1.46 MB. The original plan recorded 416.45 kB gzipped. Rebuild the baseline before comparing changes. [App.jsx](../frontend/src/App.jsx) statically imports every app page and the global modal and chat launcher.
- Keep the landing page eager. Use `React.lazy` and scoped `Suspense` fallbacks for the other pages, including both sign-in and registration render paths. Keep navigation usable while an authenticated page loads. Load modal content when it opens and defer the chat body until the user opens it, while keeping the launcher available. [FloatingChatbot.jsx](../frontend/src/components/common/FloatingChatbot.jsx)
- Import `xlsx` only for spreadsheet preview. Lazy-load `ChargingMap` when the map tab opens, so its Leaflet JavaScript and CSS stay off the default charging sessions view. Check the production import graph before adding `manualChunks` and introduce custom chunk rules only when measurements show a benefit. [CsvUploadPanel.jsx](../frontend/src/components/common/CsvUploadPanel.jsx), [Charging.jsx](../frontend/src/pages/Charging.jsx), [ChargingMap.jsx](../frontend/src/pages/ChargingMap.jsx), [Vite config](../frontend/vite.config.js)
- Lazy-load the Three.js scene with its own dashboard placeholder. If traces show meaningful render work after dashboard load, defer the scene until its card approaches the viewport. Stop animation while the document is hidden, resume on visibility change, and preserve disposal on unmount. [Dashboard.jsx](../frontend/src/pages/Dashboard.jsx), [VehicleBattery3D.jsx](../frontend/src/components/dashboard/VehicleBattery3D.jsx)

### Cut request count and shorten the critical path

- Start notifications independently of vehicle loading. Start dataset and latest-prediction reads together. Fetch insights after the latest prediction is available. Keep dataset and insight failures recoverable independently so either branch can succeed on its own. [AppContext.jsx](../frontend/src/context/AppContext.jsx)
- Count prediction calls during sign-in and dashboard entry. Bootstrap currently requests a history page per vehicle, and vehicle detail immediately requests the latest prediction again. Check which dashboard and analysis consumers need history at that point. Reuse an equivalent response when available and defer remaining history to consumers that need it where loading and error behavior can be preserved. [AppContext.jsx](../frontend/src/context/AppContext.jsx), [BatteryHealth.jsx](../frontend/src/pages/BatteryHealth.jsx), [Insights.jsx](../frontend/src/pages/Insights.jsx)
- Share the dataset request and in-flight promise between vehicle detail and its consumers. Start with Dashboard and Data Ingestion, then check Charging, Insights, and Vehicle against their existing list order, loading, and retry behavior. Keep the cache in memory, scope it to the authenticated session and vehicle, and give successful reads a short freshness window. Preserve the distinction between an empty list and a failed request. [AppContext.jsx](../frontend/src/context/AppContext.jsx), [Dashboard.jsx](../frontend/src/pages/Dashboard.jsx), [DataIngestion.jsx](../frontend/src/pages/DataIngestion.jsx), [Charging.jsx](../frontend/src/pages/Charging.jsx), [Insights.jsx](../frontend/src/pages/Insights.jsx), [Vehicle.jsx](../frontend/src/pages/Vehicle.jsx)
- Invalidate the affected vehicle after upload, processing completion or failure, battery switching, settings updates, dataset deletion, and history reset. Clear the cache on logout, unauthorized responses, and account changes. A forced retry must bypass stale data, and replies from invalidated requests must be ignored after a mutation or session change. Ensure refreshing the vehicle list can still apply cached detail when the list replaces its entries. [AppContext.jsx](../frontend/src/context/AppContext.jsx), [useVehicleDetail.js](../frontend/src/hooks/useVehicleDetail.js)
- Data Ingestion can poll the same status endpoint through both `waitForProcessing` and `DatasetStatusPanel`. Reuse the active processing poll for stage updates while keeping the panel's standalone status fetch and manual refresh. Preserve the pipeline run ID check, terminal states, timeout, and cleanup on navigation. [datasetApi.js](../frontend/src/api/datasetApi.js), [DataIngestion.jsx](../frontend/src/pages/DataIngestion.jsx), [DatasetStatusPanel.jsx](../frontend/src/components/common/DatasetStatusPanel.jsx)

## 3. Backend

### Reduce parsing work

- Benchmark `parseBuffer` by file format and upload schema. Try a delimiter split for logical records without quotes and keep the current quote-aware parser for records with quotes. Pre-normalize aliases and build a header lookup once per header set, preserving alias precedence and first-match handling for duplicate headers. Verify comma, semicolon, and tab delimiters, escaped quotes, embedded newlines, and supported encodings. [csvParserService.js](../backend/src/services/csvParserService.js), [telemetryFileService.js](../backend/src/services/telemetryFileService.js)
- Profile the BMS parser separately. It reads the logical records again for cell spreads. If that pass is significant, reuse tokenization or accumulate spreads during parsing only where all-row coverage, source row numbers, and missing and sentinel handling match the baseline. Measure peak memory as well as CPU because uploads are buffered in memory. Include spreadsheet fixtures and a large upload within the configured limit. [csvParserService.js](../backend/src/services/csvParserService.js), [uploadMiddleware.js](../backend/src/middleware/uploadMiddleware.js)
- Upload and execution currently both parse the raw telemetry. Hold reuse behind a parity check. The upload write omits `measurementDate`, and persisted `dataQuality` differs from the parser's raw `quality` object used for run counts. Matching `batteryId` and populated arrays alone cannot establish parity for legacy or reprocessed datasets. Require a complete parse result tied to the same file, battery selection, and parser version. A bounded in-process handoff is a candidate if retaining the complete result is affordable. Preserve raw parsing on cache miss, restart, changed battery, or uncertain provenance. Check output counts, measurement date and prediction ordering, anomalies, and saved stage behavior for both paths. [datasetService.js](../backend/src/services/datasetService.js), [analysisPipelineService.js](../backend/src/services/analysisPipelineService.js), [Dataset model](../backend/src/models/Dataset.js)

### Read fewer fields and verify indexes

- Start with internal projections. The upload anomaly summary needs both `anomalies.unresolvedCount` and the first anomaly title. Prior prediction stitching needs `cycleTable` and its existing sort order. Status polling can read only the dataset fields needed for ownership and status before fetching the run. Preserve current access checks and error codes. [datasetService.js](../backend/src/services/datasetService.js), [analysisPipelineService.js](../backend/src/services/analysisPipelineService.js)
- Apply `.lean()` where callers work with plain data. For public reads, compare serialized responses for current and legacy records, including defaults, nested fields, and IDs. Use array length for totals where the full filtered result is already returned. Keep the pagination count for prediction history. [idHelper.js](../backend/src/utils/idHelper.js), [vehicleService.js](../backend/src/services/vehicleService.js), [datasetService.js](../backend/src/services/datasetService.js), [predictionService.js](../backend/src/services/predictionService.js)
- Use MongoDB `explain('executionStats')` on representative development data. Test `{ datasetId: 1, startedAt: -1 }` for latest-run status and `{ vehicleId: 1, userId: 1, status: 1 }` for completed runs. For prediction history, compare plans for the actual `pipelineRunId: { $in: completed }` filter and measurement-date/creation-date sort before selecting an index. Dataset listing already has `{ vehicleId: 1, uploadedAt: -1 }`. Add an index only if it improves the measured plan enough to justify write and storage cost. [PipelineRun model](../backend/src/models/PipelineRun.js), [Prediction model](../backend/src/models/Prediction.js), [Dataset model](../backend/src/models/Dataset.js)
- Keep observable pipeline writes. Status polling reads persisted stages, and the completed run write is the publication point for predictions. Consider write consolidation only after verifying stage timing, failure handling, rollback, and restart recovery. [analysisPipelineService.js](../backend/src/services/analysisPipelineService.js), [analysisPersistenceService.js](../backend/src/services/analysisPersistenceService.js)

### Reduce bytes in transit

- Measure response encoding on the deployed HTTP path and confirm whether the edge already compresses the largest JSON responses. If app-side compression is needed, benchmark asynchronous gzip above the proposed 1 KB threshold. Handle encoding negotiation including `gzip;q=0`, append `Vary: Accept-Encoding`, preserve identity responses and status codes, and verify HEAD, bodyless responses, and content length. [app.js](../backend/src/app.js), [deployment notes](deployment.md)
- Keep the full cycle sequence and the existing root fields in the Node-to-ML request. Evaluate dropping unused per-cycle fields only after checking every consumer of the internal contract. Preserve optional per-row `batteryId` when present because Python uses it to reject mixed-battery input. Compare request bytes and validation and response parity before adopting the change. [mlClient.js](../backend/src/services/mlClient.js), [features.py](../ml-service/features.py), [ML contract](ml-backend-contract.md)

## 4. ML service

- **Approval is a prerequisite for loader changes.** The current loader marks a compatible unapproved artifact experimental and proceeds to load it, while the documented strict contract and tests expect rejection. A focused local run against temporary test fixtures reproduced two existing failures, `test_incompatible_bundle_is_rejected[unapproved]` and `test_cache_reuses_bundle_and_reloads_manifest` (6 passed, 2 failed, 15 deselected). Verify the intended deployment configuration and the unavailable behavior for revoked or unapproved releases before adding a cache or startup hook. [model_loader.py](../ml-service/model_loader.py), [inference tests](../ml-service/tests/test_inference.py), [ML contract](ml-backend-contract.md)
- Benchmark warm manifest reads and lock time separately from inference. If material, cache manifest resolution by resolved path and file identity while preserving the existing manifest and bundle change checks. Keep path containment, release validation, hash validation on reload, the recheck after loading, and cache clearing on failure. Use immutable, versioned releases. Verify replacement, revocation, corruption, file removal, and reconfiguration. A stat-based cache can miss edits that preserve its metadata key, so document the supported release procedure and verify it against the revocation requirement. [app.py](../ml-service/app.py), [model_loader.py](../ml-service/model_loader.py)
- Consider pre-warming only after the approval baseline passes. Measure process startup to readiness and first successful prediction separately because pre-warming moves loading work into startup. Use the same gated loader and preserve service startup and health reporting when the model is unavailable. [app.py](../ml-service/app.py)
- Treat the RUL single-row slice as a low-priority micro-optimization. If profiling supports it, pass the original DataFrame when all rows are pending prediction. Keep the mixed-batch behavior, exact feature order, and zero RUL after the first observed EOL crossing. [rul_policy.py](../ml-service/rul_policy.py)

## 5. Reduce application code by 50%

### Baseline and target

At commit `fac9a39`, the checkout contains 183,060 physical lines across Git-tracked text files. The reported estimate of about 118,000 LOC uses an unknown counting scope. The tracked total includes 88,597 lines under `.agents/`, 57,704 under `data/` and `sample_data/`, and 10,393 in npm lockfiles. Use the narrower, reproducible application baseline below for the reduction target.

| Application source | Physical lines |
| :--- | ---: |
| `frontend/src/`, `frontend/index.html`, and the served `frontend/public/landing.html` | 9,993 |
| `backend/src/` | 5,617 |
| `ml-service/app.py`, `features.py`, `model_loader.py`, and `rul_policy.py` | 302 |
| **Total** | **15,912** |

Target **7,956 application lines or fewer** with the same supported functionality. Count newline-delimited physical lines in Git-tracked files, including the final line without a newline. Record nonblank lines as a cross-check (baseline 14,585). Include replacement code wherever it lives, including code moved out of the listed paths and maintained source behind any generated runtime code. Record tests, offline research and training tools, data, lockfiles, and skill files outside this target. Preserve those workflows and assets. Treat 50% as the goal and report any verified shortfall. The current review identifies starting points and has yet to establish 7,956 safely removable lines.

### Candidates in review order

| Candidate | Proposed reduction and evidence to collect |
| :--- | :--- |
| Unused frontend exports | Repository reference searches found definitions only for `Gauge`, `capacityHistory`, and `voltageHistory`. Confirm imports, tests, and dynamic references, then remove the unused exports. `LineChart` in the same chart module is used by Insights. [Charts.jsx](../frontend/src/components/charts/Charts.jsx), [insights.js](../frontend/src/utils/insights.js), [Insights.jsx](../frontend/src/pages/Insights.jsx) |
| Repeated data loading | Replace repeated dataset request and refresh logic with the shared path in Section 2. Reuse the active status polling loop where both clients are observing the same run. Count net deletions after adding session isolation, retry, and stale-response handling. [AppContext.jsx](../frontend/src/context/AppContext.jsx), [DataIngestion.jsx](../frontend/src/pages/DataIngestion.jsx), [DatasetStatusPanel.jsx](../frontend/src/components/common/DatasetStatusPanel.jsx) |
| Telemetry decoding and header checks | The upload validator calls `validateHeaders`, `parseBuffer` calls it again, and both paths decode the file. Explore reusing decoded logical records and resolved headers within a request. Preserve structured validation errors, spreadsheet and CSV support, explicit mappings, and the fallback for processing raw files after restart. [datasetValidator.js](../backend/src/validators/datasetValidator.js), [csvParserService.js](../backend/src/services/csvParserService.js) |
| Landing page navigation | The live landing page serves a 962-line HTML document in an iframe. Its React wrapper wires link clicks and also listens for `VOLTSENSE_NAV`, while the documented source path uses `data-route` anchors. Trace both navigation paths and callers of `/landing.html` before simplifying. Preserve direct access, in-app sign-in and registration, keyboard interaction, and mobile layout. [LandingPage.jsx](../frontend/src/pages/LandingPage.jsx), [landing.html](../frontend/public/landing.html) |
| Repeated UI rendering | Inspect the Insights page, digital-twin chart, and charging map for duplicate render branches or calculations that existing components can replace. Measure the specific repeated blocks before proposing deletion. Preserve chart data and interactions, charging provider states, accessible labels, and loading, empty, and error states. [Insights.jsx](../frontend/src/pages/Insights.jsx), [DigitalTwinHealthChart.jsx](../frontend/src/components/charts/DigitalTwinHealthChart.jsx), [ChargingMap.jsx](../frontend/src/pages/ChargingMap.jsx) |

### Acceptance for each approved batch

1. Trace references from entry points, public routes, dynamic loads, static URLs, tests, package scripts, and documented CLI or deployment workflows. Record the specific deletion, the surviving behavior or evidence of non-use, and the affected scenarios.
2. Land small, revertible batches after implementation is approved. Record deleted lines, added or moved lines, and the cumulative net reduction against the fixed baseline. Retain readable formatting and regression coverage, and keep generated code and data out of the savings calculation.
3. Run the applicable checks in Section 6 and compare changed behavior against the baseline. Cover sign-in and session recovery, client and API routes, response and error shapes, saved and legacy records, CSV and spreadsheet upload, pipeline completion and failure, battery switching, deletion and restart recovery, and the ML approval and unavailable paths where affected. Verify visual and interactive parity in a browser when editing rendered flows.
4. Report the verified reduction and measured runtime effects. If the remaining cuts require removing features, changing contracts, or weakening validation, record the gap and leave those cuts outside the approved scope.

## 6. Verification and benchmarking

Use the same checkout configuration, machine, fixtures, and deployment path for each before-and-after comparison. Record the commit, input size and format, run count, concurrency, and whether caches were cold or warm. Use authorized local fixtures for inference measurements and leave production artifacts, evaluation splits, and model approvals untouched.

| Flow | Record | Regression checks |
| :--- | :--- | :--- |
| Landing and first dashboard | All JS and CSS fetched on each flow, transferred and gzip bytes, page and API request counts, time to usable content | Navigation and loading states, sign-in, lazy chunk failures, map and 3D loading |
| Vehicle switching and tab navigation | Duplicate dataset and prediction calls, time to usable data, warm-cache request count | Empty and failed requests, forced retry, stale replies, upload and deletion, logout and account changes |
| Upload and status | Parse wall time, event-loop delay, peak memory, time to accepted upload, time to terminal status, status poll count | Supported formats, existing datasets, battery selection, retries, failed and completed stages, equivalent parsed output |
| Database and HTTP | Keys and documents examined, query latency, response bytes, and compression CPU cost under concurrent requests | Response shape and ownership, pagination, content negotiation, run visibility |
| ML | Cold startup, first request, warm `p50` and `p95` latency, request bytes, and error counts | Unavailable responses and release changes, input validation, feature and prediction parity |

Run targeted regressions and the applicable full suites after approved implementation. Use `npm test` in `backend/`, `npm run test:smoke` and `npm run build` in `frontend/`, and `python -m pytest` with a test-capable ML environment in `ml-service/`. Record baseline failures separately and report the measurements alongside pass/fail counts. Keep conditional changes only when the measurements justify their complexity.
