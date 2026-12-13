# VoltSense — Complete Project & Presentation Guide

This guide explains the **entire VoltSense platform** end-to-end—every page, every chart and 3D/map visualization, the backend telemetry pipeline, the machine learning service, and *why* each engineering decision was made—backed by live screenshots from the running stack (`http://localhost:5173`) after ingesting `first.csv` and `second.csv`.

---

## 1. High-Level System Architecture (What & Why)

VoltSense is separated into **three decoupled services** so web/user-state concerns, heavy telemetry parsing, and strict ML inference remain isolated:

```mermaid
flowchart LR
    U["Browser (React + Vite :5173)"] -->|"JWT + REST JSON (/api/*)"| BE["Backend API (Node / Express :5000)"]
    BE -->|"Mongoose ODM"| DB[("MongoDB")]
    BE -->|"Local raw uploads"| FS[("File Storage")]
    BE -->|"POST /predict (cycleTable >= 7)"| ML["ML Service (FastAPI / Python :8000)"]
    BE -->|"Explain pre-computed ML results"| GROQ["Groq API (Llama 3.3)"]
    BE -->|"Nearby EV chargers"| MAP["Open Charge Map -> OSM Overpass"]
```

### Why Three Services?
1. **Frontend (`frontend/`, React 18 + Vite + Tailwind CSS):** Owns UI rendering, client-side spreadsheet previewing (first 256 KB), interactive SVG/Three.js/Leaflet visualizations, and conversational UX.
2. **Backend (`backend/`, Node.js + Express + Mongoose):** Owns authentication (JWT + `bcryptjs`), multi-format telemetry parsing (`.csv`, `.xlsx`, `.xls`), rule-based anomaly screening, charging session extraction, 7-stage `PipelineRun` orchestration, MongoDB persistence, and external API calls (`Groq`, `Open Charge Map` / `Overpass`) so API keys never leak to the browser.
3. **ML Service (`ml-service/`, Python 3.11 + FastAPI + scikit-learn):** Strictly stateless inference (`GET /health`, `POST /predict`). It has **zero database access** and enforces a versioned feature contract (`capacity-history-v2`), SHA-256 artifact verification, and an explicit approval manifest before serving predictions.

---

## 2. Live Dataset Walkthrough (`first.csv` + `second.csv`)

In the captured session (**Reed Parmar**, vehicle `My EV` — `Tesla · Model 3 Long Range · 2023`, `82 kWh` nominal pack):
1. **`first.csv`** (`150 rows`, `42` discharge cycles, `battery_id: HYUNDAI-IONIQ5-AWD-2023-04`, measured `May 30, 2026`): established the Cycle 1 reference capacity of **`110.73 Ah`** (`110.7294 Ah`) and reached Cycle 42 at **`108.35 Ah`** (**`97.9%` SOH**, **`364 cycles` RUL**, `1` anomaly flagged).
2. **`second.csv`** (`150 rows`, `42` discharge cycles, measured `Oct 28, 2026`): automatically stitched onto `first.csv` as **Cycles 43–84** without resetting the Cycle 1 baseline, reaching **`105.70 Ah`** (**`95.5%` SOH**, **`304 cycles` RUL**, estimated EOL at **Cycle 388**, `0` new anomalies, `42` charging sessions / `1,244.8 kWh`).

---

## 3. Public Landing Page & Authentication Flow

### 3.1 Landing Page (`LandingPage.jsx` + `public/landing.html`)
`LandingPage.jsx` embeds `public/landing.html` inside a full-viewport iframe and bridges clicks on `[data-route="login"]` and `[data-route="register"]` into React state (`AppContext`).

#### Hero & Interactive X-Ray EV Diagram
![Landing Page Hero](screenshots/15-landing-hero.png)
- **What it shows:** Isometric wireframe EV chassis highlighting individual battery modules in the floorboard skateboard pack, paired with a floating telemetry card (`Battery Health 94.2%`, `Charge Level 82%`, `Remaining Useful Life 680 cycles`, `Healthy`).
- **Why:** Immediately teaches non-technical stakeholders the core mental model—VoltSense translates raw electrical streams into module-level visibility and three clear numbers.

#### Conceptual Health & Lifespan Curves (*"Health today. Life ahead."*)
![Landing Page Curves](screenshots/17-landing-curves.png)
- **Left Graph (Battery Health):** Capacity retention (`100%` down to `94.2%`) across cycles, where each dot represents an uploaded cycle log.
- **Right Graph (Remaining Useful Life):** Observed history up to `"Today"` (solid green) transitioning into a dashed projection line down to `"End of life"`.
- **Why:** Visually separates **measured past degradation** (solid line) from **model-projected future fade** (dashed line)—a convention preserved across every chart in the app.

#### Interactive Metric Explorer & Onboarding Steps
| Metric Explorer (*SOC vs SOH vs RUL*) | Onboarding Workflow |
| :---: | :---: |
| ![Landing Interactive Battery](screenshots/18-landing-interactive.png) | ![Landing Onboarding Steps](screenshots/19-landing-steps.png) |

- **Metric Explorer:** Lets users drag sliders to see why **SOC** (how full the pack is *right now*) differs from **SOH** (permanent capacity retained vs. factory new, shown by the striped loss zone) and **RUL** (remaining cycles until EOL).
- **3-Step Flow:** `01 Add your vehicle` -> `02 Provide battery data` -> `03 Understand your battery`.

### 3.2 Authentication (`SignIn.jsx` + `authController.js`)
- Supports **Sign In**, **Create Account** (`bcryptjs` password hashing + JWT stored in `localStorage` as `voltsense_token`), and a **One-Click Demo Operator** (`POST /api/auth/demo-login`).
- `App.jsx` waits for session verification (`authChecked`) before rendering to avoid UI flicker on refresh.

---

## 4. Page-by-Page & Graph-by-Graph Walkthrough (Live Populated Views)

### 4.1 Command Center (`Dashboard.jsx`)

![Command Center Populated Top](screenshots/21-dashboard-populated-top.png)
![Command Center Populated Bottom](screenshots/22-dashboard-populated-bottom.png)

#### What Every Element Does & Why
1. **Top Bar & Sidebar Shell:** Shows active vehicle badge (`My EV · Active Pack`), unread notification indicator, user avatar (`Reed Parmar`), and `Pipeline Engine v2.4-active` indicator.
2. **4 KPI Cards (with Provenance Tags):**
   - **State of Health (`95.5%` · `EMPIRICAL`):** `105.70 Ah / 110.73 Ah = 95.5%` (`Healthy`). Tagged `EMPIRICAL` so users know it comes from measured discharge capacity retention rather than guesswork.
   - **Remaining Useful Life (`304 cycles` · `MODEL (EXP.)`):** ML-projected discharge cycles remaining to `80%` EOL. Tagged `MODEL (EXP.)` because the canonical ML model is an experimental candidate pending full production approval.
   - **BMS State of Charge (`27%` · `MEASURED`):** Latest `soc` value captured from the telemetry stream.
   - **Telemetry Anomalies (`1 events`):** Aggregates `unresolvedCount` across **all** processed uploads (`first.csv` had `1` flagged event + `second.csv` had `0` = `1` total requiring engineering review).
3. **Latest Telemetry Finding:** Summarizes the **most recent** file's (`second.csv`) screening against generic Li-ion reference limits, alongside **Source Pack** (`My EV`), **Mean Pack Temp**, and **Pipeline Status** (`Completed`).
4. **Recent Telemetry Datasets Table:** Lists `second.csv` (`150` records, `42` discharge cycles, `processed`) and `first.csv` (`150` records, `42` discharge cycles, `processed`).
5. **3D Battery Pack Monitor (`VehicleBattery3D.jsx` — Three.js WebGL):**
   - Renders an extruded translucent EV body, 4 rotating wheels, and an underfloor skateboard tray with **16 illustrative modules** (`8 × 2`).
   - Now that `SOH = 95.5%` (`>= 85%`), the pack glows **bright teal** (`X-RAY BATTERY PACK | 95.5% SOH (pack)`). At `80–84%` it shifts to amber, and below `80%` to red.
   - Supports drag-to-orbit, `Ctrl+scroll` zoom (never hijacking page scroll), click-to-inspect module raycasting, and `IntersectionObserver` pausing when off-screen.
6. **Quick Actions & Battery Intelligence Advisory (`BatteryAssistant.jsx`):** Direct module shortcuts plus instant Q&A chips that display local rule answers immediately while refining with **Groq Llama 3.3** in the background.

---

### 4.2 Battery Anomalies (`BatteryAnomalies.jsx` + `anomalyService.js`)

![Battery Anomalies Populated](screenshots/23-anomalies-populated.png)

#### What It Does & Why
- **Header Disclaimer:** *"Screened against generic Li-ion reference limits, not your vehicle's manufacturer limits."* Hardcoded fabricated profiles ("Profile A–D") were intentionally removed so VoltSense never presents invented OEM tolerances.
- **KPI Strip (for latest active dataset `second.csv`):** `Nominal / Healthy`, `0 EVENTS` across `150 telemetry records`, `< 0.15 V` Max Voltage Imbalance, `< 8 °C` Max Thermal Delta.
- **Diagnosed Telemetry Anomalies (Left):** Category filter bar (`All`, `Critical`, `Voltage`, `Thermal`, `Current`) groups row-level breaches into occurrence counts with measured value, threshold, explanation, and corrective action.
- **Profile Envelope Specifications (Right — `vehicleProfiles.js`):**
  - **Voltage Limits:** Cell `2.8 V – 4.25 V`, max spread `0.15 V` (high if `> 0.225 V`). Pack limits are `Not evaluated` because nominal pack voltage differs across 400 V / 800 V architectures.
  - **Thermal Envelope:** Operating `-20 °C – 55 °C`, warning `>= 45 °C`, critical `>= 60 °C`, max gradient `8 °C`, and **sensor open-circuit fault detection** at `<= -35 °C`.
  - **Current Envelope:** Intentionally `Not evaluated` (`null`) because safe C-rate limits depend on undisclosed cell chemistry/pack specs.

---

### 4.3 SOH & Remaining Useful Life (`BatteryHealth.jsx`)

`BatteryHealth.jsx` provides a **Dual View Switcher** so both everyday EV drivers and battery engineers get the exact level of detail they need.

#### View 1 — Simple Overview (`BatterySpeedometer.jsx`)
![SOH Simple Overview Speedometer](screenshots/24-soh-speedometer.png)

- **Graph — `BatterySpeedometer`:**
  - A 180° semi-circular SVG instrument gauge (`0%` left -> `100%` right) with a drop-shadowed needle pointing to **`95.5%`** (`GOOD CONDITION`).
  - **Color zones dynamically track `eolThreshold` (`80%`):** Red (`BAD`, `< 70%`), Yellow (`FINE`, `70%–79%`), Green (`GOOD`, `80%+`).
  - **Bottom summary tiles:** `REMAINING LIFE: 304 cycles`, `PACK TEMPERATURE: 23.9°C (Optimal thermal range)`, `CARE RECOMMENDATION: Charge 20% - 80%`.
- **Right Column:** **Battery Health Verdict** (*"Your battery is performing normally"*) and **Everyday Battery Care** tips.

#### View 2 — Detailed Graphs (Engineering View)
![SOH Detailed Top Cards](screenshots/25-soh-detailed-top.png)

- **Top 3 Cards:**
  1. **Current Health Assessment (`BatteryHealthMeter.jsx`):** Horizontal physical battery-pack fill bar at **`95.5%`** (`Healthy Battery`, `>= 90%` emerald; `80–89%` amber; `< 80%` rose) with a dashed vertical marker at the **`80%` End-of-Life Level**, plus `REFERENCE BASELINE: 110.73 Ah` vs `CURRENT RETENTION: 105.70 Ah`.
  2. **Remaining Useful Life Estimate:** **`304 CYCLES`** to `80%` EOL, with an expandable *"What does this estimate assume?"* disclosure.
  3. **Capacity Retention:** `Measured Usable Capacity: 105.7 Ah`, `Reference Baseline (New): 110.73 Ah`, **`Net Capacity Loss: 5.03 Ah (4.5%)`**.
- **Operating Conditions Strip (visible in full page):** `Mean Temperature: 23.9°C`, `Operating Voltage: 696.1 V`, `Internal Resistance: 49.06 mΩ`, `Battery Status: Healthy`.

##### Graph Tab 1 — Digital Twin (`DigitalTwinHealthChart.jsx`)
![Digital Twin SOH and Lifespan Chart](screenshots/26-chart-digital-twin.png)
- **What it plots:**
  - **Amber curve (`Past Uploads`):** Earlier stitched cycles (`Cycles 1–54`).
  - **Emerald curve (`Actual Measured Cycles`):** Latest observed window (`Cycles 55–84`) ending at the vertical dashed milestone line (`Current Cycle: 84 · Latest SOH: 95.5%`).
  - **Cyan dashed curve (`Predicted EOL Trajectory`):** Projects future fade from Cycle `84` (`95.5%`) down to the **`80% EOL Limit`** (red dashed line) at **Cycle `388`** (`~4 years remaining based on observed 0.050 pp/cyc fade rate`).
- **Why:** Unifies multi-upload longitudinal history and ML lifespan projection in one interactive SVG with hover crosshairs and tooltips.

##### Graph Tab 2 — Stress Scenarios (Years) (`DigitalTwinHealthChart.jsx`)
![Lifecycle Stress Scenarios Chart](screenshots/27-chart-stress-scenarios.png)
- **What it plots:** 0–4 year comparative benchmark aging curves:
  - **Blue (`1.5%/year`):** Low Charge Cycle stress.
  - **Amber (`1.9%/year`):** Medium Commute.
  - **Red (`2.4%/year`):** High Fast-Charge Stress.
- **Vehicle Pin:** Plots `Current: 95.5% SOH` at **Year 3** (derived from `2026 - 2023 model year`), visually showing the pack is tracking right along the **Low Charge Cycle (`1.5%/year`)** healthy benchmark.

##### Graph Tab 3 — Capacity (Ah vs Cycle) (`DigitalTwinHealthChart.jsx`)
![Capacity Ah vs Cycle Chart](screenshots/28-chart-capacity-ah.png)
- **What it plots:** Raw electrochemical discharge capacity retention from **`110.73 Ah`** at Cycle 1 down to **`105.70 Ah`** at Cycle 84. Note the visible slope inflection at **Cycle 42–43**, where `first.csv` transitions into `second.csv`.

##### Lower Section — Longitudinal Log, Findings & Recommendations
![SOH Detailed Bottom Section](screenshots/29-soh-detailed-bottom.png)
- **Longitudinal Evaluation Log (`BatteryEventTimeline`):** Shows both period checkpoints (`C84: Oct 28, 2026 · 105.70 Ah · 95.5%` and `C42: May 30, 2026 · 108.35 Ah · 97.9%`).
- **Key Battery Findings & Actionable Recommendations:** Rule-derived operational guidance (`23.9°C` comfortable thermal profile, `20%–80%` daily charging).

---

### 4.4 Charging & Telemetry (`Charging.jsx` & `ChargingMap.jsx`)

#### Tab 1 — My Charging (`Charging.jsx`)
![Charging Sessions Populated](screenshots/30-charging-sessions-populated.png)
- **What is shown for `second.csv`:**
  - **`42` Charging sessions (`EXTRACTED`)**, **`1,244.8 kWh` Energy charged (`CALCULATED`)**, **`38 min` Average duration (`DERIVED`)**, **`38.9%` Time spent charging (`MEASURED`)**.
  - **Charging history table:** Cycle `43` (`33 min`, `24.9 kWh`, `0% -> 91.3%`, `+91.3%`, `Complete`), Cycle `44` (`40 min`, `30.5 kWh`, `0% -> 92.4%`, `Complete`), etc., with **Download Charging Cycles (42)** CSV export.
- **How sessions are extracted (`csvParserService.js`):**
  1. Uses explicit `type` column (`"charge"`) or infers a charging signal when a discrete operation-type value correlates strictly with rising SoC and stationary vehicle speed (`< 0.5`). Falls back to `current > 0.05 A` when stationary (`avgSpeed <= 1`).
  2. Merges fragmented dips within the same cycle separated by `<= 120 s`.
  3. Integrates estimated energy: `mean_voltage × ∑(|I| × Δt / 3600) / 1000` kWh.
  4. **Data honesty guardrails:** Marks sessions `Complete` only when charging encoding is verified, `duration > 0`, and SoC is present and non-decreasing; otherwise labels them `Needs verification` or `Insufficient data`.

#### Tab 2 — Find Stations (`ChargingMap.jsx` + `chargingService.js`)
![Charging Station Finder Map](screenshots/06-charging-map.png)
- **What is shown:** Live GPS (`19.183° N, 72.856° E`), `25%` battery slider (`~115 km` usable range on the `82 kWh` pack), Leaflet OpenStreetMap plotting **8 nearby stations**, and **Available Stations** highlighting `TOP SUGGESTED MATCH: Kulupwadi (5.3 km, 3.3 kW, Safe reach, Reserve: 110 km)` with Google Maps links.
- **Range & Ranking Math:**
  - Usable range: `Math.round(((capacityKWh * (batteryPercent / 100) * 1000) / 160) * 0.90)` km (`160 Wh/km` baseline with `10%` safety reserve).
  - Reachability tiers: `Safe reach` (`dist <= 75%` of usable range), `Tight reach` (`75–100%`), `Out of range` (`> usableRangeKm`).
  - Smart Top Match: At `<= 20%` SoC, picks **nearest** reachable; at `21–60%`, prefers **highest kW** within `3 km` of closest; above `60%`, picks nearest reachable.
  - **Backend Waterfall (`chargingService.js`):** Queries **Open Charge Map** (if `OCM_API_KEY` is set) -> falls back to **OpenStreetMap Overpass** (3-mirror failover + 5-min cache + Haversine distance).

---

### 4.5 Dataset Ingestion (`DataIngestion.jsx` + `CsvUploadPanel.jsx`)

![Dataset Ingestion Populated](screenshots/20-data-ingestion-populated.png)

- **What is shown:**
  - **Client CSV Preview (`second.csv`):** `23.8 KB · 25 columns · 150 rows · delimiter ","` showing `battery_id` (`HYUNDAI-IONIQ5-AWD-2023-04`) and `Timestamp`.
  - **Authoritative Server Results:** All 5 checks `completed` (*File & schema validation*, *Battery telemetry anomalies*, *SOH estimation*, *RUL prediction*, *Charging-session extraction*). Notice how the server explicitly flags charging encoding honesty: *"Charging encoding/current sign is NOT verified, so sessions are marked 'Needs verification' and energy is an estimate."*
  - **`DatasetStatusPanel`:** Displays all 7 persisted `PipelineRun` stages (`validation`, `schemaMapping`, `cleaning`, `missingValueHandling`, `outlierDetection`, `featureEngineering`, `normalization`) as `completed`.
  - **Ingested Datasets Table:** `second.csv` (`150 rows`, `processed`, `0 anomalies`) and `first.csv` (`150 rows`, `processed`, `1 flagged`), each with a **Delete** button (cascading cleanup + vehicle repair).
- **Why this architecture exists (`analysisPipelineService.js` + `analysisPersistenceService.js`):**
  - **SHA-256 deduplication** prevents duplicate storage of identical uploads, and **per-vehicle locking (`resourceLock.js`)** prevents concurrent write races.
  - **Longitudinal cycle stitching:** Reads prior completed `Prediction.cycleTable` records and offsets `second.csv` cycles (`43–84`) seamlessly onto `first.csv` (`1–42`).
  - **Atomic commit & recovery:** Vehicle pointers (`latestSOH`, `latestRUL`, `latestPredictionId`) update only after `run.status = 'completed'`; errors roll back partial records (`rollbackRun`), and restarts recover interrupted runs (`reconcileInterruptedRuns`).

---

### 4.6 Insight (`Insights.jsx`)

#### Tab 1 — Diagnostics & AI (with Live Groq Llama 3.3 Output)
![Insight Diagnostics and Groq AI](screenshots/31-insights-groq-ai.png)
- **What is shown:** Clicking **"Explain My Battery Condition"** generated a structured **`AI DIAGNOSTIC SUMMARY (GROQ LLM)`** card explaining `95.5%` SOH and `304` remaining cycles in plain English, broken into **What Your SOH Means**, **Remaining Life & Model Context**, **Supporting Evidence** (`105.7 Ah vs 110.7294 Ah`), **Analysis Scope & Limitations**, and **Recommended Practical Next Steps**, followed by **Diagnostic Battery Summary**, **Operating Strengths**, and **Battery Health Rationale** (`Historical capacity · Observed`).
- **Architectural Guardrail (`groqService.js`):** Groq **never predicts or invents** SOH/RUL numbers. The backend passes the authoritative ML numbers into a strict JSON system prompt and falls back to `buildDeterministicExplanation()` if Groq is unconfigured or offline.

#### Tab 2 — Past Analyses & Analysis Details (`LineChart`)
| Past Analyses List | Analysis Details & `LineChart` |
| :---: | :---: |
| ![Past Analyses Populated](screenshots/32-insights-past-analyses-populated.png) | ![Analysis Detail Curve](screenshots/33-analysis-detail-curve.png) |

- **Past Analyses:** Filterable by vehicle and status (`Oct 28, 2026: SOH 95.5% / RUL ~304 cycles` and `May 30, 2026: SOH 97.9% / RUL ~364 cycles`).
- **Analysis Details (`AnalysisDetailPage` + `LineChart` in `Charts.jsx`):** Clicking the Cycle 84 evaluation opens its standalone record (`95.5%`, `304 cycles`, `105.7 Ah`, `Cycle 84`) and renders the **`CYCLE DEGRADATION CURVE`** across Cycles `1–84`, clearly showing the continuous stitched trajectory across `first.csv` (`1–42`) and `second.csv` (`43–84`).

#### Tab 3 — Activity Timeline
![Activity Timeline Populated](screenshots/34-insights-timeline-populated.png)
- Merges both dataset uploads (`second.csv`, `first.csv`) and both Cycle 84 (`95.5%`) & Cycle 42 (`97.9%`) evaluations into a unified descending IST audit log.

---

### 4.7 Vehicle Profile (`Vehicle.jsx`), Settings (`Settings.jsx`), Help (`Help.jsx`) & Floating Chatbot

| Vehicle Profile (Populated) | Settings |
| :---: | :---: |
| ![Vehicle Profile Populated](screenshots/35-vehicle-profile-populated.png) | ![Settings](screenshots/12-settings.png) |

| Documentation & FAQ | Floating AI Chatbot |
| :---: | :---: |
| ![Help & FAQ](screenshots/13-help.png) | ![Floating Chatbot](screenshots/14-floating-chatbot.png) |

- **Vehicle Profile (`Vehicle.jsx`):** Shows `My EV` (`Tesla · Model 3 Long Range · 2023`) updated with `95.5%` Battery health (`Healthy`), `27%` State of charge, `84 cycles` Cycle count, `82 kWh` Battery size, and `Data source: Uploaded file · second.csv`, plus **Edit Details**, **Reset** (cascading cleanup preserving vehicle metadata), and **Remove**.
- **Settings (`Settings.jsx`):** Updates profile name (`PATCH /api/users/profile`) and stores ECU sampling rate (`10 Hz`), imbalance alert (`10 mV`), EOL threshold (`80%`), and auto re-analyze toggle in `localStorage`.
- **Documentation & FAQ (`Help.jsx`):** Searchable, category-filtered knowledge base.
- **Floating Chatbot (`FloatingChatbot.jsx`):** Bottom-right contextual Groq Llama 3.3 chat widget bound to `activeVehicle` and `latestPredictionId`.

---

## 5. Under the Hood: Telemetry Math & ML Integrity (`ml-service/`)

### 5.1 Deterministic Telemetry Calculations (`csvParserService.js`)
- **Empirical SOH:**
  $$\text{SOH}_{\text{empirical}} = \min\left(100,\ \max\left(0,\ \frac{Q_{\text{latest}}}{Q_1} \times 100\right)\right)$$
  Always anchored to **Cycle 1** (`Q[1] = 110.73 Ah`), never a future maximum, preventing look-ahead leakage.
- **Degradation Slope:** OLS linear regression (`fitLinearRegression`) over `(cycle, SOH)` yielding slope (`pp/cyc`) and $R^2$.
- **Load-Step Internal Resistance (`49.06 mΩ`):** Median of `(|V - V_load| / |I_load|) * 1000` mΩ (filtered to `(0, 1000)` mΩ).
- **Operational Time Share (`38.9%` charging):** Integrates elapsed `dt` split by NASA current convention: Discharge (`I < -0.05 A`), Charge (`I > 0.05 A`), Rest (`|I| <= 0.05 A`).

### 5.2 Machine Learning Architecture, Features & Exact Metrics (`ml-service/`)

#### 1. Why Regression Metrics (MAE, RMSE, $R^2$, Pearson $r$) — Not Classification Precision/Recall
VoltSense's ML service solves **two continuous regression problems**, not classification:
- **Target 1 — Discharge Capacity (`Ah`):** Predicts usable capacity at cycle $t$, then derives $\text{SOH (\%)} = \min(100,\ 100 \times \text{capacity} / Q[1])$.
- **Target 2 — Remaining Useful Life (`completed_discharge_cycles`):** Predicts how many cycles remain before capacity first crosses $\le 80\%$ of Cycle 1 capacity (`EOL`).

Because outputs are continuous numbers rather than discrete class labels, performance is evaluated with **MAE** (Mean Absolute Error), **RMSE** (Root Mean Squared Error), **$R^2$** (Coefficient of Determination), and **Pearson $r$** rather than classification accuracy/precision/recall. Health badges (`Healthy >= 90%`, `Attention 80–89%`, `Critical < 80%`) are deterministic thresholds applied afterward.

#### 2. All 13 Causal Input Features (`features.py`, Contract `capacity-history-v2`)
Every feature for target cycle $t$ is computed **strictly from prior completed cycles $1 \dots t-1$** (`prev = caps[:-1]` in `build_row()`). Observed capacity $Q[t]$ is validated for the terminal EOL check but **never** enters the feature vector:

| # | Feature Name | Formula | Purpose / Physical Intuition |
| :---: | :--- | :--- | :--- |
| 1 | `cycle_idx` | $t$ | Current completed discharge cycle index |
| 2 | `log_cycle` | $\ln(1 + t)$ | Captures early logarithmic SEI-layer stabilization |
| 3 | `cycle_squared` | $t^2$ | Captures accelerating late-life degradation ("knee" curvature) |
| 4 | `cycle_sqrt` | $\sqrt{t}$ | Models diffusion-limited SEI growth scaling ($\propto \sqrt{t}$) |
| 5 | `cap_lag1` | $Q[t-1]$ | Most recent completed discharge capacity (autoregressive anchor) |
| 6 | `cap_lag2` | $Q[t-2]$ | Two-cycle lag to dampen single-cycle sensor/rest-rebound noise |
| 7 | `cap_lag5` | $Q[t-5]$ | Five-cycle lookback anchor (enforces `MIN_CYCLES = 7`) |
| 8 | `cap_roll3` | $\text{mean}(Q[t-3 : t])$ | Short 3-cycle local capacity moving average |
| 9 | `cap_roll5` | $\text{mean}(Q[t-5 : t])$ | Smooth 5-cycle local capacity trend |
| 10 | `deg_rate` | $(Q[1] - Q[t-1]) / (t - 2)$ | Cumulative average fade rate (Ah/cycle) since Cycle 1 |
| 11 | `deg_rate5` | $(Q[t-5] - Q[t-1]) / 4$ | Recent 5-cycle local fade slope (sensitive to slope changes) |
| 12 | `initial_cap` | $Q[1]$ | First completed discharge reference capacity (sets cell scale) |
| 13 | `cap_drop_pct` | $100 \times (Q[1] - Q[t-1]) / Q[1]$ | Cumulative percentage capacity lost prior to cycle $t$ |

- **Why `MIN_CYCLES = 7`?** Computing `cap_lag5` and `cap_roll5` strictly before cycle $t$ requires at least 6 prior cycles ($t \ge 7$).

#### 3. Models, Preprocessing & Battery-Disjoint Splits (`training.py`, `manifest.json`)
- **Pipeline (`scikit-learn 1.6.1`, `seed = 42`):** `Pipeline([('scale', StandardScaler()), ('regressor', estimator)])`, where `StandardScaler` is fitted **strictly on the training partition**.
- **Model Selection (selected by lowest validation `battery_mean_mae` between `RandomForestRegressor` and `GradientBoostingRegressor`):**
  - **Capacity (`bundle['capacity']`):** `GradientBoostingRegressor(n_estimators=100, max_depth=3, learning_rate=0.08, random_state=42)` — trained on **442 records across 8 batteries**.
  - **RUL (`bundle['rul']`):** `RandomForestRegressor(n_estimators=200, max_depth=12, criterion='squared_error', random_state=42)` — trained on **159 strictly pre-EOL records across 3 non-censored training batteries** (censored batteries that never crossed 80% EOL are excluded rather than imputed).
- **Strict Battery-Disjoint Partitions (14 NASA cells, zero overlap):**
  - **Train (8 cells):** `B0005, B0006, B0025, B0027, B0028, B0029, B0046, B0047`
  - **Validation (3 cells, 209 capacity rows):** `B0007, B0030, B0048` (`B0007` provides `117` pre-EOL + `45` post-EOL RUL rows)
  - **Final Held-Out Test (3 cells, 194 capacity rows):** `B0018, B0031, B0032` (`B0018` provides `68` pre-EOL + `58` post-EOL RUL rows)
- **Observed-EOL Terminal Guard (`rul_policy.py`, `observed-eol-terminal-v1`):** If the supplied cycle history has already crossed $\le 80\%$ SOH, `predict_rul()` forces `rul = 0` deterministically without calling the RUL regressor (blocking `58` positive raw regressor outputs on post-EOL test rows).

#### 4. Exact Validation & Held-Out Test Metrics vs. Baselines (`manifest.json`)
| Split / Task | Candidate Model | Candidate MAE | Candidate RMSE | Candidate $R^2$ | Pearson $r$ | Baseline Definition & Score |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Validation — Capacity (`209` rows, `3` cells)** | `GradientBoosting` | `0.0110 Ah` | `0.0163 Ah` | `0.9882` | `0.9945` | `RandomForest`: MAE `0.0136 Ah`, $R^2$ `0.9801` |
| **Validation — SOH (`209` rows, `3` cells)** | `GradientBoosting` | `0.523 pp` | `0.812 pp` | `0.9911` | — | `RandomForest`: MAE `0.556 pp`, $R^2$ `0.9896` |
| **Final Test — Capacity (`194` rows, `3` cells)** | `GradientBoosting` | `0.0124 Ah` | `0.0208 Ah` | `0.9812` | `0.9907` | Persistence ($Q[t-1]$): MAE `0.0139 Ah`, **RMSE `0.0207 Ah`**, $R^2$ `0.9814` |
| **Final Test — SOH (`194` rows, `3` cells)** | `GradientBoosting` | `0.509 pp` | `1.050 pp` | `0.9891` | `0.9946` | Persistence: MAE `0.549 pp`, **RMSE `1.019 pp`**, $R^2$ `0.9898` |
| **Final Test — RUL Pre-EOL Raw (`68` rows, `B0018`)** | `RandomForest` | `8.70 cycles` | `10.87 cycles` | `0.6934` | `0.8847` | Train-mean baseline: MAE `17.16 cyc`, RMSE `19.91 cyc`, $R^2$ `-0.0289` |
| **Final Test — RUL Serving Pre-EOL (`68` rows, `B0018`)** | `RandomForest` + rounding | `8.74 cycles` | `10.90 cycles` | `0.6918` | `0.8841` | Same-policy baseline: MAE `17.18 cyc`, RMSE `19.94 cyc`, $R^2$ `-0.0318` |
| **Final Test — RUL Observed EOL (`58` rows, `B0018`)** | `observed-eol-terminal-v1` | `0.0 cycles` | `0.0 cycles` | — | — | `positive_terminal_rul = 0` (`58` raw post-EOL leaks blocked) |

*(Note: `all_observed` RUL serving across all `126` rows of `B0018` reports MAE `4.71 cycles`, RMSE `8.00 cycles`, $R^2$ `0.8728`, but `manifest.json` explicitly warns to quote `pre_eol` for forecasting accuracy because `all_observed` includes `58` deterministic zero rows.)*

#### 5. Why Current Inference Is Marked Experimental (`approved: false`)
- Legacy notebooks split cycles randomly across train/test for the same battery ID, inflating apparent $R^2$ to `0.88–0.94` via target leakage (`ML_LEAKAGE_AUDIT.md`).
- Under strict battery-disjoint evaluation in [approval-review.json](../ml-service/models/canonical/approval-review.json), `nasa-20261016-candidate-v3` remains **unapproved (`is_experimental: true`, confidence `calibrated: false`)** for three documented reasons:
  1. Held-out batteries (`B0018, B0031, B0032`) had been previously inspected (`previously_inspected_test: true`), making this a confirmation rerun rather than a fresh blind test.
  2. Only **1** held-out test battery (`B0018`) had observed 80% EOL crossings—insufficient evidence across batteries for production deployment.
  3. Capacity **RMSE** (`0.0208 Ah`) / SOH **RMSE** (`1.050 pp`) did not beat the persistence baseline (`0.0207 Ah` / `1.019 pp`).
- Consequently, the UI labels predictions `Model (Exp.)`, `model_loader.py` verifies SHA-256 + feature/policy contracts on load, and `analysisPipelineService.js` applies a scale-mismatch guard (`modelSoh < 50%` falls back to empirical SOH, which is why the 110 Ah EV pack displays `95.5%` empirical SOH alongside the ML `304` cycles RUL).

---

## 6. NASA Battery Dataset Reference (PPT Data Dictionary)

Source dataset: [Kaggle — NASA Battery Dataset (`patrickfleith/nasa-battery-dataset`)](https://www.kaggle.com/datasets/patrickfleith/nasa-battery-dataset)

| Column / Field Name | What the Column Consists Of | Attribute / Data Type |
| :--- | :--- | :--- |
| `cycle` | Top-level structure containing the operations performed during a battery cycle, such as charge, discharge, and impedance | Nominal / Categorical |
| `type` | Identifies the operation being performed: `charge`, `discharge`, or `impedance` | Nominal |
| `ambient_temperature` | Ambient temperature surrounding the battery, measured in °C | Continuous / Ratio |
| `time` | Date and time at which the cycle/operation starts | Temporal / Date-Time |
| `Voltage_measured` | Battery terminal voltage measured during the operation, in Volts | Continuous / Ratio |
| `Current_measured` | Battery output current measured during the operation, in Amperes | Continuous / Ratio |
| `Temperature_measured` | Battery temperature measured during the operation, in °C | Continuous / Interval |
| `Current_charge` | Current measured at the charger during charging, or at the load during discharge, in Amperes | Continuous / Ratio |
| `Voltage_charge` | Voltage measured at the charger during charging, or at the load during discharge, in Volts | Continuous / Ratio |
| `Time` | Time elapsed during the individual operation/cycle, measured in seconds | Continuous / Ratio |
| `Capacity` | Battery discharge capacity measured in Ampere-hours (Ah), when discharged down to 2.7 V | Continuous / Ratio |
| `Sense_current` | Current flowing through the impedance-test sense branch, in Amperes | Continuous / Ratio |
| `Battery_current` | Current flowing through the battery branch during impedance measurement, in Amperes | Continuous / Ratio |
| `Current_ratio` | Ratio between the sense-branch current and battery-branch current | Continuous / Ratio |
| `Battery_impedance` | Battery impedance calculated from the raw impedance-test measurements, in Ohms | Continuous / Ratio |
| `Rectified_impedance` | Calibrated and smoothed battery impedance, in Ohms | Continuous / Ratio |
| `Re` | Estimated electrolyte resistance of the battery, in Ohms | Continuous / Ratio |
| `Rct` | Estimated charge-transfer resistance, in Ohms | Continuous / Ratio |

---

## 7. Project Functionality, Implementation & Future Expansion (PPT Summary)

- **User & EV Profile Management:** Develop the React frontend with secure authentication, user profiles, and EV management, including vehicle details, battery capacity, VIN, and specifications.
- **Battery Data Processing & Prediction:** Upload and validate battery telemetry CSV files through the Node.js/Express backend, process cycle-level data, and generate SOH, RUL, degradation trends, and battery diagnostics. A Python ML pipeline uses NASA battery data with Random Forest and Gradient Boosting models.
- **Explainable Battery Insights & Recommendations:** Analyze factors such as temperature, charging cycles, capacity degradation, internal resistance, and cell imbalance to provide battery-health insights, alerts, and maintenance recommendations.
- **Monitoring & EV Assistance:** Provide an interactive dashboard with SOH, RUL, battery status, degradation trends, prediction history, alerts, and nearby EV charging stations using live/manual location with OpenStreetMap-based data.
- **Future Expansion:** Extend the platform with real-time BMS/CAN telemetry, per-car-model training, cell-level monitoring, direct ML-model integration, fleet management, multi-vehicle monitoring, and advanced predictive maintenance.

---

## 8. Key Talking Points for Your Presentation

- **Scientific Integrity & Honesty:** VoltSense visibly distinguishes `EMPIRICAL`, `MEASURED`, `EXTRACTED`, and `MODEL (EXP.)` values, rejects data leakage via strictly causal `t-1..t-5` features and battery-disjoint splits, and keeps experimental models gated/labeled rather than hiding negative baselines.
- **Longitudinal Continuity:** Uploading `first.csv` then `second.csv` stitches Cycles `1–42` and `43–84` together (`97.9%` -> `95.5%` SOH, `110.73 Ah` -> `105.70 Ah`) while preserving the Cycle 1 baseline.
- **Resilient Pipeline Engineering:** SHA-256 upload deduplication, per-vehicle locking, 7-stage persisted `PipelineRun` tracking, atomic commit pointers, error rollback, and startup crash recovery.
- **Explainable AI Done Safely:** Groq Llama 3.3 translates verified ML/telemetry numbers into owner-friendly JSON explanations with automatic deterministic rule-engine fallback.
