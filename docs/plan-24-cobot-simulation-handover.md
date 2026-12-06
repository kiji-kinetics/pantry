# Plan 24 Handover — Cobot Simulations for Pantry Workflows

**Date:** 2026-12-06  
**Status:** Paused while workflow simulations are refined first  
**Related:** [Plan 24 — Cobot bakes](plan-24-cafeos-bakery-automation.md), [KIT-02 — Physics and equipment models](specs/areas/kitchen/02-physics-and-equipment-models.md), [KIT-03 — Recipe workflows](specs/areas/kitchen/03-recipe-workflows.md), [Calibration worksheet](plan-42-calibration-worksheet.md)

## 1. Baseline at Pause

| Area | Current State | Production / Git Status |
| --- | --- | --- |
| **4-Tray Ceiling Gantry (Plan 24)** | Overhead `fairino-fr10` loads, bakes, and unloads all 4 `MBCO-4ME` oven rails onto Cooling Rack Slots #5–#8 at 500 Hz MuJoCo WASM (`0.04°` max tray tilt, `0` unexpected arm contacts). | Live on `https://pantry.kiji.sh` |
| **Plan 24 Server & Gateway Core** | Simulation phase S1–S6 (`BakeRunActor`, `DeviceFleetActor` dispatch ledger, `shop-gateway` typed cobot adapter, controller simulator, shadow mode) complete. | Live on `https://pantry.kiji.sh` |
| **Plan 106 Bake Plan UI** | `Bakes -> Plan` renders 17 products, level/price proposals, row drawers, `Accept`/`Keep` actions, and oven capacity updates with 0 console/HTTP errors. | Live on `https://pantry.kiji.sh` (D1 migrated) |
| **Storefront & Commerce** | `pantry-commerce` and `kiji-shop` (`https://shop.kiji.sh/`, `https://menu.kiji.sh/`) live with all 24 menu items and 0 console/HTTP errors. | Live |
| **100% Menu Workflow Coverage** | 22 Simulator workflows (`Drinks 7`, `Bakes 7`, `Robots 4`, `Shifts 4`), including `Matcha latte`, `Houjicha latte`, `Apple pastry`, `Pear pastry`, and `Nectarine pastry`. Legacy `Siphon coffee` and `Ginger black tea` removed. | Pushed to `origin/dev` (deploy via `pnpm portal:deploy` when ready) |
| **Fast Portal Deploy** | `pnpm portal:deploy` ships UI + WASM updates in ~1 min using `--containers-rollout=none` and deployed `shop-gateway` binary reuse (no Docker rebuild). | Pushed to `origin/dev` |

## 2. Entry Gate — Before Resuming Cobot Simulations

Refine the discrete-event workflow simulations until these five checks hold true. Cobot physics should automate workflows whose timings, yields, and handoffs are already trusted:

1. **Verified recipe timings and yields:** Active menu workflows (financiers, savoury pies, fruit pastries, and bar drinks) use realistic prep, bake, cool, and pack durations matching kitchen tests instead of rough `assumed` placeholders.
2. **Accurate multi-product shift schedules:** Full-shift simulations (`Financier morning`, `Café shift`, `bakery-shift`) reflect real daily demand mixes, oven rail contention, cooling rack capacity, and staff handoffs without artificial deadlocks.
3. **Clear automation boundary per workflow:** Each workflow separates cobot-assisted steps (oven rail loading/unloading, cold-carrier transfers, repeatable bar tasks) from human-owned steps (dough lamination, fruit slicing, almond cream piping, demoulding, visual checks, gift-box packing).
4. **Aligned `Bakes -> Plan` -> Simulator batches:** Daily tray counts proposed by Plan 106 (`Bakes -> Plan`) map cleanly to recipe batch sizes (12 fruit pastries/tray, 24 financiers/3 moulds, 12 pies/tray).
5. **Clean Portal baseline:** `pnpm portal:deploy` is run so `https://pantry.kiji.sh` serves the refined workflows with zero console or HTTP errors.

## 3. Phased Resume Plan

### Phase 1 — Workflow & Bake Plan Demand into Multi-Tray Cobot Shifts
- Add a bridge from `Bakes -> Plan` (Plan 106) and multi-tray bake workflows (`financier-bake`, `apple-pastry`, `pear-pastry`, `nectarine-pastry`, `pastry-bench`) into `packages/production-simulation/src/recipes/bakery/gantry-bake.ts`.
- Support mixed-product 4-rail oven shifts (for example, 2 trays financiers + 2 trays fruit pastries) with distinct bake durations and staggered unload order.
- Feed observed MuJoCo transfer durations back into the discrete-event shift schedule so total shift makespan reflects true robot cycle time.
- **Exit:** An operator simulates a Plan 106 day plan or multi-tray bake workflow directly on the 4-rail ceiling gantry with reconciled cycle times.

### Phase 2 — Arm & Mount Comparison Mode (Plan 24 Hardware Gate)
- Evaluate all six modeled arms in `crates/bakery-native` (`fairino-fr10`, `fairino-fr5`, `universal-robots-ur5e`, `fanuc-crx10ial`, `dobot-cr10`, `ufactory-xarm6`) across candidate ceiling mounts (`Option A1`, `Option A2`, and `Option B` where reachable) on the same 4-tray workflow shift.
- Report side-by-side metrics in the Simulator UI and headless CLI output: full-shift cycle time, hourly tray throughput, peak joint torque as `%` of motor rating, minimum clearance (mm) especially on Rail #4, max tray tilt (`°`), and contact safety verdict.
- **Exit:** Reproducible comparison receipt (JSON + UI table) ranks arm + mount pairs on real workflow shifts for the hardware purchase decision.

### Phase 3 — Tolerance Stress Sweep & Safety Envelope
- Add a deterministic multi-seed perturbation sweep (`±5–15 mm` tray X/Y offset, `±2–5°` yaw error, `±20%` tray mass across financier/pie/pastry loads, and varied gripper/rail friction).
- Report pass rate, worst-case tray tilt, peak contact force, and failure modes per arm/mount pair, tuning gripper lead-in or motion clearances where needed.
- **Exit:** Chosen arm + mount passes ≥ 95% of perturbed 4-tray cycles within nominal kitchen tolerances (`±10 mm`, `±3°`) with zero unsafe high-force collisions.

### Phase 4 — Interactive Fault Drills, Clearance HUD & 3D BakeRun View
- Expose interactive fault drills (`blocked-rack`, `closed-door`, `lost-grip`, mid-shift pause/recovery receipts) in the ceiling gantry workspace.
- Add a Rail #4 clearance camera preset and live joint torque / safety margin HUD.
- Wire `BakeRunActor` observed state (`GET .../bakes/proposals/:id/run`) into the Three.js kitchen view (completing the visual link noted as deferred in Plan 24 S4).
- **Exit:** An operator injects a fault mid-shift, inspects clearance and joint torque, settles the hold (`continue` or `stop`), and sees the 3D kitchen agree with the task graph and timeline.

### Phase 5 — Physical Hardware Cutover & Live Shadow Twin
- Order the selected cobot arm and mount based on Phase 2 and Phase 3 receipts.
- Record physical cell measurements in [Calibration worksheet](plan-42-calibration-worksheet.md) and update `assets/bakery-mujoco/` geometry and masses.
- Stream real `shop-gateway` controller telemetry into the Portal shadow twin (Plan 24 S5: zero commands sent, observed vs. planned timing drift recorded) before enabling operator-approved dispatch.
- **Exit:** Physical shadow twin completes 3 consecutive bakery shifts with zero unmodeled collisions and bounded timing drift.

## 4. Guardrails & Day-1 Resume Commands

- Always work in a clean git worktree branched from `origin/dev`; never edit the main checkout directly.
- Keep all MuJoCo physics inside `crates/bakery-native` and verify `pnpm lint:physics-bundle` on any bundle change.
- Run type checks, recipe tests, and `pnpm lint:static` before pushing to `origin/dev`; use `pnpm portal:deploy` for fast UI releases once approved.

```bash
git fetch origin dev
git worktree add -b feat/cobot-workflow-phase-1 .claude/worktrees/cobot-workflow-phase-1 origin/dev
cd .claude/worktrees/cobot-workflow-phase-1
pnpm install --frozen-lockfile --prefer-offline
node scripts/repo-binaries.mjs fetch
pnpm --filter @kiji-kinetics/platform exec vitest run tests/menu-coverage-recipes.test.ts
pnpm lint:static
```
