# UI redesign — decision log

Source brief: `fixtures/pitflow-redesign/` (generic spec, roadmap, acceptance list, SVG concepts).
Work branch: `ui-redesign`, one commit per phase. Mining semantics (solver model, grades,
reserve accounting, acceptance/undo rules) are not changed.

## Baseline (phase 0, before any change)

| Check            | Result                                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| `pnpm typecheck` | pass                                                                                                  |
| `pnpm lint`      | pass                                                                                                  |
| `pnpm build`     | pass; main chunk `index-*.js` 1 670.85 kB (518.97 kB gzip), Vite >500 kB chunk warning (pre-existing) |
| Automated tests  | none in `src` (CLAUDE.md: no tests unless asked); `benchline/tests` cover only the Benchline engines  |

## Deviations from the brief

| Brief                                                                             | Decision                                                                                                                                                              | Reason                                                                                                                                                     |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Left sidebar navigation; IA Blocks / Schedule / Dependencies / History / Settings | Compact top bar; real pages kept (Extraction, Drilling, Resources, Deviation, Benchline); blocks, dependencies and history stay inside Extraction as panels / drawers | Extraction already has a 340 px left and 300 px right column; a sidebar takes width from the schedule grid. "No drill / 3D modules" would drop real pages. |
| Scenarios module                                                                  | Deferred to a separate feature                                                                                                                                        | Needs a new persisted structure and a migration.                                                                                                           |
| Vitest / RTL / Playwright, audit, release notes, screenshot folders               | Not added (CLAUDE.md). Each phase is checked with typecheck, lint, build and manual checks in the running app; this file is the decision log.                         | Project rule.                                                                                                                                              |
| AG Grid, React Flow, ECharts                                                      | No new dependencies: antd `Table`, plain SVG for the dependency neighbourhood, `chart.js` (already a dependency) lazy-loaded for charts.                              | Small data (hundreds of blocks, ≤ 366 days); no bundle growth or licence review.                                                                           |
| Resizable right inspector                                                         | Existing day drawer (`DayAllocationDrawer`) enriched                                                                                                                  | Already exists and works at every width.                                                                                                                   |
| Inter font                                                                        | System font stack with tabular numerals                                                                                                                               | No font dependency.                                                                                                                                        |
| Generic ±10 % tolerance, cutoffs                                                  | Existing per-row tolerance, `oreCutoffEq`, release threshold and lock logic                                                                                           | Domain rules in CLAUDE.md.                                                                                                                                 |
| Import preview                                                                    | Kept as is: the mapping modal shows a sample per field, the summary lists row errors / duplicate warnings and the merge diff                                          | Already covers the brief's requirement.                                                                                                                    |

## Phase 1 — theme, shell, preferences

- `app/theme.ts`: light/dark themes from the brief's palette (antd `defaultAlgorithm` / `darkAlgorithm`). Primary darkened to #8A5B20 (≈6:1 on white; the old #b4652a was ≈4:1, below AA for text); dark mode uses #E9AA54 with dark text on primary buttons.
- `app/ThemeVars.tsx` publishes `--pf-*` CSS variables from the active tokens and sets `html[data-theme]` (Benchline already follows it). All hard-coded colours outside Benchline now use them.
- Theme preference Auto / Light / Dark (Auto follows `prefers-color-scheme` live) and side-panel collapse state persist: store **v15**, additive migration (defaults only). Older code ignores the two new keys (zod strips unknown keys), so switching back to `main` keeps the data.
- Header 48 px; page tabs, theme and language selects. Both side panels collapse to a strip; below 1200 px they open as drawers from buttons above the content. Dark logo variant `assets/pit-flow-logo-dark.svg` (navy text → light).
- Checked in headless Chrome (1440×900 light/dark, 1024×768): import, range, collapse + reload, theme + reload, language switch keeps theme, all pages render, Benchline follows dark.
- Pre-existing dev warning noticed: `BlockListItem` receives a ref from `rc-virtual-list` (function component without `forwardRef`) — to fix in phase 4.

## Phase 2 — schedule grid

- Summary strip (`ScheduleSummary.tsx`, `summary.ts`) derived from `computeResults` on each render: ore t, waste t, ore-tonnage-weighted Cu / Mo / Cu-eq over the range, "days in band" per row (denominator = days with a result, status ≠ n/a; limits count days within the limit), blocks used, stale note. Replaces the one-line toolbar summary.
- Totals column (right, frozen): tonnes summed, grades ore-tonnage-weighted — same rules as the daily values.
- Spreadsheet behaviour over target, result and info rows (`grid.ts`, `GridCell.tsx`, `useGridKeyboard.ts`): roving focus, click / Shift+click / drag selection, arrows (Shift extends, Ctrl/⌘ to edge), Home/End, Tab, Enter/F2 or typing to edit, Enter saves and moves down, Esc cancels, Delete resets to default, Ctrl/⌘+A. Selection lives in its own small store so moving it re-renders only the affected cells. Allocation rows keep their click → day-exception behaviour.
- Clipboard: copy as TSV (dot decimals, no separators); paste validated as a whole — not-a-number, out of [min, max], read-only rows or values beyond the table list every problem in a dialog and change nothing; one value fills the whole selection. Values are rounded to the row precision, as typing did before.
- Number parsing: in whole-tonne rows "70,000" is read as thousands (as Excel copies it), not 70.000; decimal comma still works for grades.
- Draft undo / redo of target edits (`targetHistory`, not persisted, 100 steps, cleared when the range changes): Ctrl/⌘+Z, Ctrl/⌘+Shift+Z, Ctrl+Y and toolbar buttons. Acceptance undo unchanged. `setTargets` applies a paste / fill / clear as one update and one undo step.
- Toolbar: undo/redo, info-row toggle, "Focus on table" (collapses both side panels), keyboard help.
- Checked in headless Chrome: typing edit, undo/redo, 2×2 paste with decimal comma, invalid paste rejected with nothing changed, fill "50,000" → 50 000 t, Delete, copy TSV, arrow focus, solve → summary and totals.
- Pre-existing dev warning: `findDOMNode` from the Tooltip around `Space.Compact` in `ExportButtons` — to fix in phase 7.

## Phase 3 — day inspector, status, charts, solver runs

- Day drawer (`DayAllocationDrawer.tsx`): per row target (≤ cap for limits), tolerance band bounds from the row settings, achieved, signed Δ in the row unit (none for limits; no sign when it rounds to 0), Δ % against the target (n/a for limits and zero targets — `evaluateRow` semantics unchanged), status in words + symbol. The existing `explain()` texts are shown as "Possible causes" with a note that they are inferred from start-of-day stock, not proven.
- Status never by colour alone: result cells show ! / ✕ symbols and "outside band" / "over limit" text; limit rows say "within limit" / "over limit".
- Charts (`ScheduleCharts.tsx`, lazy; chart.js shared chunk with Benchline): ore per day vs target and tolerance band, Cu / Mo vs targets, ore + waste stacked. Solver output only; labelled as calculated, the grid is the table equivalent.
- `useSolve`: one run at a time (second click ignored while a run exists), run ids — a result or error of a run that is no longer current is dropped; edits during a run still make the result stale via the input hash (`useIsStale`). Screen-reader live status (phase while running, then status and stale). Solver statuses and warnings unchanged; there is no "infeasible" state because targets are soft.
- Main chunk 1 704.73 kB (530.31 kB gzip) after phases 1–3; Benchline chunk 89 kB, chart.js 204 kB lazy shared chunk.

## Phase 4 — blocks and dependencies

- Availability filter (Available / Locked / Exhausted) with the same rule as the existing "locked" tag (a parent still holds stock); filters and collapsed groups live in a non-persisted store (`useBlockFilters`), so they survive a language switch.
- Multiple parents (AND), which the model and store already supported: the block dialog has a multi-select validated with `findCycleIfSet` (cycle chain shown, Save disabled); dependency mode keeps click = replace parent, Ctrl/⌘+click adds or removes an extra parent; clicking a current parent removes only that parent (it used to clear all).
- Dependencies drawer (`DependencyDrawer.tsx`): release rule explained with the configured threshold; searchable table (material, remaining, availability, depends on, required by — tags select a block); SVG neighbourhood of the selected block (up to 3 levels of prerequisites above and dependents below, arrows prerequisite → dependent, focusable nodes, "+N more" beyond 8 per level). Editing opens the existing block dialog. Rendered outside the block list's paste target so a paste in the drawer can never start a block import.
- `BlockListItem` uses `forwardRef` (fixes the virtual-list ref warning).
- Import: unchanged (see deviations table).
- Checked in headless Chrome: set parent, Ctrl+click second parent, cycle refused with chain, Locked filter, dialog shows both parents and held tonnes, drawer table + graph (light/dark), paste inside the drawer ignored.
- Pre-existing dev warning: antd `InputNumber addonAfter` deprecation in `BlockModal` — phase 7.

## Phase 5 — acceptance preview and history

- `planAcceptance(schedule, userInputs)` (store/slices/history.ts) is the single calculation of the per-block effect (before, extracted, after = max(before − extracted, 0), clamped flag, totals, scheduled blocks no longer in the list). `acceptSchedule` now uses it; the committed entry and balances are unchanged (same checks in the same order, same history entry).
- Accept opens a preview dialog (`AcceptModal.tsx`): period, block count, extracted tonnes, per-block table with totals, what happens and that it can be undone, warnings for clamped / missing blocks. Disabled while the result is stale (same rule as before). Double commit is impossible: the first acceptance clears the schedule, a second call returns "no schedule".
- History drawer (`HistoryDrawer.tsx`, toolbar button "History (n)"; the list in Settings became a button): entries newest first with kind (accepted schedule / actuals), period, time, tonnes, blocks; per-block detail; CSV export of an entry (UTF-8 BOM); undo only on the latest entry with the existing texts (`useUndoLast`, shared with the toolbar — also reports "blocks no longer exist", which the old settings list did not). For actuals entries no "after" column, since the import also recalculates stock and grades.
- Checked in headless Chrome: preview "after" equals the committed balance for each block, totals match the history entry, undo from the drawer restores all balances, Accept disabled after a target edit.

## Phase 6 — performance (scenarios deferred)

Measured, not estimated. Production builds of `main` (exported with `git archive`) and of this branch, served with `vite preview`, driven in headless Chrome 158 on an Apple M3. Synthetic dataset: 150 blocks (6 elevations, MF/WD), 30-day horizon (largest preset in both versions; ~2 100 table cells after solving, 54 allocation rows). Time = action → React render/commit → forced layout, until the next task (frame-independent). Two runs each.

| Interaction                                      | `main`            | redesign     |
| ------------------------------------------------ | ----------------- | ------------ |
| Render the 30-day grid (preset click, no result) | 52–62 ms          | 42–47 ms     |
| Collapse / expand allocation rows after solve    | 65–69 ms (median) | 52–61 ms     |
| Commit one target edit                           | 7.0–7.2 ms        | 15.9–17.4 ms |
| Move the selection (arrow key)                   | —                 | 0.2–0.3 ms   |

- The edit commit is ~10 ms slower. A CPU profile shows the time in antd's table re-rendering all cells after a target change (same as before: columns depend on the targets) plus moving focus to the next cell after Enter (layout and the sticky-scroll sync). Still within one 60 Hz frame; no long tasks. A memo key on grid cells was tried and gave no measurable gain, so it was not kept.
- Selection moves re-render only the cells whose state changes (separate store), hence ~0.3 ms.
- No virtualisation: not needed at these sizes.
- Scenarios: deferred (see deviations).

## Phase 7 — accessibility and responsive polish

- Contrast measured on the real theme tokens (`theme.getDesignToken`, WCAG formula), both modes. Failing pairs fixed: light error text 3.3 → 5.6:1 (#CF1322), light warning text 1.9 → 6.8:1 (#874D00, warning backgrounds pinned to the usual light yellows), tertiary / label text 3.4 → 5.4:1 (light) and 4.4 → 6.3:1 (dark), dark error text 3.8 → 4.8:1. All text pairs used by the app now meet AA (≥ 4.5:1); primary buttons 5.8:1 (light) / 6.8:1 (dark). Not changed: input placeholders (antd default).
- Day headers: the header cell itself is the button. Before, antd's hidden measure row duplicated the focusable title (every day header was tabbable twice, inside an `aria-hidden` row).
- Grid ARIA: the table is `role="grid"`, label cells `rowheader`, the focusable cell div is the `gridcell` (its td is presentational).
- Below 1000 px the page tabs become a select (they overflowed at 768 px).
- `ExportButtons`: tooltip attaches to a plain element (fixes the `findDOMNode` warning).
- Checked in headless Chrome: keyboard tab order (toolbar → grid toolbar → day headers once each → grid, Tab leaves the grid at the row end), visible focus ring, 1024×768 and 768×1024 (no page-level horizontal scroll, no clipped controls, side panels as drawers), 1440×900 and 1920×1080 light/dark.

## Summary

**Done:** phases 0–7 above. **Deferred:** scenarios (separate feature). **Not done by decision:** automated tests, audit / screenshot folders (CLAUDE.md), new dependencies.

**Known limitations / follow-ups**

- antd deprecation warning in dev: `InputNumber addonAfter` (BlockModal, SettingsDrawer, ApplyAllPopover, DayExceptionModal) — still works; switch to `Space.Compact` or `suffix` separately.
- Benchline source files are not Prettier-formatted (pre-existing; kept verbatim from the standalone app).
- Main chunk is above Vite's 500 kB warning (pre-existing; 1 671 → 1 726 kB after all phases, +3 %; gzip 519 → 537 kB).
- A target edit costs ~16 ms instead of ~7 ms (phase 6), within one frame.

**Persistence:** store v15 adds `themePref` and `layout` (defaults only). Older builds ignore the two keys, so data stays readable after switching back. Draft target history, block-list filters and grid selection are in memory only.

**Rollback:** the work is on branch `ui-redesign` (one commit per phase); not merging it, or reverting individual phase commits, restores the previous UI. No data migration needs undoing.
