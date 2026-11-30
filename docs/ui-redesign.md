# UI redesign — decision log

Source brief: `fixtures/pitflow-redesign/` (generic spec, roadmap, acceptance list, SVG concepts).
Work branch: `ui-redesign`, one commit per phase. Mining semantics (solver model, grades,
reserve accounting, acceptance/undo rules) are not changed.

## Baseline (phase 0, before any change)

| Check | Result |
|---|---|
| `pnpm typecheck` | pass |
| `pnpm lint` | pass |
| `pnpm build` | pass; main chunk `index-*.js` 1 670.85 kB (518.97 kB gzip), Vite >500 kB chunk warning (pre-existing) |
| Automated tests | none in `src` (CLAUDE.md: no tests unless asked); `benchline/tests` cover only the Benchline engines |

## Deviations from the brief

| Brief | Decision | Reason |
|---|---|---|
| Left sidebar navigation; IA Blocks / Schedule / Dependencies / History / Settings | Compact top bar; real pages kept (Extraction, Drilling, Resources, Deviation, Benchline); blocks, dependencies and history stay inside Extraction as panels / drawers | Extraction already has a 340 px left and 300 px right column; a sidebar takes width from the schedule grid. "No drill / 3D modules" would drop real pages. |
| Scenarios module | Deferred to a separate feature | Needs a new persisted structure and a migration. |
| Vitest / RTL / Playwright, audit, release notes, screenshot folders | Not added (CLAUDE.md). Each phase is checked with typecheck, lint, build and manual checks in the running app; this file is the decision log. | Project rule. |
| AG Grid, React Flow, ECharts | No new dependencies: antd `Table`, plain SVG for the dependency neighbourhood, `chart.js` (already a dependency) lazy-loaded for charts. | Small data (hundreds of blocks, ≤ 366 days); no bundle growth or licence review. |
| Resizable right inspector | Existing day drawer (`DayAllocationDrawer`) enriched | Already exists and works at every width. |
| Inter font | System font stack with tabular numerals | No font dependency. |
| Generic ±10 % tolerance, cutoffs | Existing per-row tolerance, `oreCutoffEq`, release threshold and lock logic | Domain rules in CLAUDE.md. |
| Import preview | Kept as is: the mapping modal shows a sample per field, the summary lists row errors / duplicate warnings and the merge diff | Already covers the brief's requirement. |
