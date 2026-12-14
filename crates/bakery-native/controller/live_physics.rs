//! Real 500 Hz MuJoCo 4.0.0 door actuation, coupled two-arm conflict
//! verification, and hot-tray thermal dynamics for `cobot-controller`
//! (Plan 24 / Plan 42B M3–M4).
//!
//! Lives under `controller/` (outside `src/`), so the pinned browser WASM
//! bundle identity stays unchanged while `cobot-controller` exercises live
//! MuJoCo door hinge actuation, coupled two-arm collision space checks, and
//! oven/tray thermal state tracking.
use std::collections::BTreeMap;

use anyhow::{Context, Result, ensure};
use bakery_native::artifact::digest;
use bakery_native::assets::Assets;
use bakery_native::gantry_control::{CLAMP_OPEN_M, DOOR_OPEN_DEG, GantrySetup};
use bakery_native::host::Stopped;
use bakery_native::native::{GantryControl, GantryEngine, MAX_TRAYS};
use bakery_native::station_reply::{Command, DenseStation, Opening, Reply, StationHost, round_n};
use bakery_native::two_arm_cell::{
    self, Outcome as TwoArmOutcome, Task as TwoArmTask, TwoArmCore, TwoArmMode, TwoArmStation,
};
use serde::Serialize;

const DOOR_TIMESTEP_S: f64 = 0.002;
const DOOR_MAX_STEPS: usize = 2_000;
const DOOR_OPEN_TARGET_RAD: f64 = DOOR_OPEN_DEG * std::f64::consts::PI / 180.0;
const DOOR_OPEN_CLEAR_RAD: f64 = 1.65;
const DOOR_CLOSED_LATCH_RAD: f64 = 0.05;
/// World position dead-center in the MBCO-4ME door swing arc (θ ≈ 45°).
const DOOR_OBSTACLE_SWING_POS: [f64; 3] = [0.43, -0.37, 1.166];

const AMBIENT_TEMP_C: f64 = 24.0;
/// Threshold above which a retrieved tray is flagged as a hot-tray transfer.
pub const HOT_TRAY_THRESHOLD_C: f64 = 60.0;
/// Newtonian bake heating time constant for a loaded tray inside MBCO-4ME (s).
const TRAY_BAKE_TAU_S: f64 = 180.0;
/// Chamber convective heat-loss time constant while the oven door is open (s).
const DOOR_INFILTRATION_TAU_S: f64 = 65.0;
/// Convective cooling time constant for a hot tray carried through shop air (s).
const TRAY_TRANSIT_COOL_TAU_S: f64 = 240.0;
/// Maximum safe hot-tray grip dwell before clamp thermal-budget violation (s).
pub const MAX_HOT_GRIP_SECONDS: f64 = 60.0;

/// Measured MuJoCo 4.0.0 door-hinge actuation & physical obstruction evidence
/// from `gantry-workcell/native.xml` (`oven/mbco4_door_hinge`, ±85 N·m).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DoorActuationEvidence {
    pub open_seconds: f64,
    pub close_seconds: f64,
    pub settled_open_rad: f64,
    pub settled_closed_rad: f64,
    pub obstructed_max_rad: f64,
    pub obstructed_contacts: usize,
    pub obstructed_stalled: bool,
    pub digest: String,
}

/// Measured MuJoCo 4.0.0 coupled two-arm swap and collision evidence from
/// `two-arm-workcell/native.xml` (2× FR10 + 2 free trays + MBCO-4ME).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TwoArmCoupledEvidence {
    pub overlapped_cycle_seconds: f64,
    pub overlapped_interlock_wait_s: f64,
    pub overlapped_min_arm_mm: f64,
    pub overlapped_min_tray_mm: f64,
    pub overlapped_contacts: usize,
    pub overlapped_digest: String,
    pub conflict_detected: bool,
    pub conflict_min_arm_mm: f64,
    pub conflict_contacts: usize,
    pub conflict_max_force_n: f64,
    pub conflict_digest: String,
}

/// Runs real 500 Hz MuJoCo door-hinge actuation (open, close, and physically
/// obstructed stall) on the MBCO-4ME articulated oven door.
pub fn run_door_actuation_probe(assets: &Assets) -> Result<DoorActuationEvidence> {
    let (model_path, setup_path, _) = assets.gantry()?;
    let setup: GantrySetup = bakery_native::artifact::read_json(&setup_path)?;
    let mut engine = GantryEngine::load(&model_path)?;
    let parked_trays: [[f64; 3]; MAX_TRAYS] = setup.tray_park_positions;
    let standby_q = [0.0, -1.25, 1.55, -1.87, -1.57, 0.0];
    let standby_rail = -0.75;

    let ctrl_for = |door_rad: f64| GantryControl {
        rail_x: standby_rail,
        rail_v: 0.0,
        q_target: standby_q,
        qd_target: [0.0; 6],
        clamp_m: CLAMP_OPEN_M,
        door_rad,
        handle_rad: 0.0,
        fan_rad_s: 0.0,
        damper_rad: 0.0,
        carrying: false,
        compliant: false,
    };

    // 1. Open cycle: 0 -> 104° under ±85 N·m door actuator.
    engine.stage_start(standby_rail, standby_q, CLAMP_OPEN_M, 0.0, parked_trays);
    engine.set_obstacle_pos(setup.obstacle_parked_pos);
    let mut open_steps = DOOR_MAX_STEPS;
    let mut settled_open_rad = 0.0;
    for step in 1..=DOOR_MAX_STEPS {
        engine.step_with_control(ctrl_for(DOOR_OPEN_TARGET_RAD))?;
        let m = engine.measure(0);
        settled_open_rad = m.door_rad;
        if open_steps == DOOR_MAX_STEPS && m.door_rad >= DOOR_OPEN_CLEAR_RAD {
            open_steps = step;
        }
        if step >= open_steps + 100 {
            break;
        }
    }
    ensure!(
        settled_open_rad >= DOOR_OPEN_CLEAR_RAD,
        "MBCO-4ME door failed to open cleanly: settled at {settled_open_rad:.3} rad"
    );

    // 2. Close cycle: 104° -> 0° latch.
    let mut close_steps = DOOR_MAX_STEPS;
    let mut settled_closed_rad = settled_open_rad;
    for step in 1..=DOOR_MAX_STEPS {
        engine.step_with_control(ctrl_for(0.0))?;
        let m = engine.measure(0);
        settled_closed_rad = m.door_rad;
        if close_steps == DOOR_MAX_STEPS && m.door_rad <= DOOR_CLOSED_LATCH_RAD {
            close_steps = step;
        }
        if step >= close_steps + 100 {
            break;
        }
    }
    ensure!(
        settled_closed_rad <= DOOR_CLOSED_LATCH_RAD,
        "MBCO-4ME door failed to close cleanly: settled at {settled_closed_rad:.3} rad"
    );

    // 3. Physically obstructed door sweep: obstacle in swing arc stalls door.
    engine.stage_start(standby_rail, standby_q, CLAMP_OPEN_M, 0.0, parked_trays);
    engine.set_obstacle_pos(DOOR_OBSTACLE_SWING_POS);
    let mut obstructed_max_rad = 0.0_f64;
    let mut obstructed_contacts = 0usize;
    for _ in 0..800 {
        engine.step_with_control(ctrl_for(DOOR_OPEN_TARGET_RAD))?;
        let m = engine.measure(0);
        obstructed_max_rad = obstructed_max_rad.max(m.door_rad);
        for pair in engine.contacts()? {
            if (pair.first.geometry.contains("mbco4_door")
                || pair.second.geometry.contains("mbco4_door"))
                && (pair.first.geometry.contains("obstacle")
                    || pair.second.geometry.contains("obstacle"))
            {
                obstructed_contacts += 1;
            }
        }
    }
    let obstructed_stalled = obstructed_max_rad < 1.50 && obstructed_contacts > 0;
    ensure!(
        obstructed_stalled,
        "Obstructed MBCO-4ME door did not stall against obstacle (max={obstructed_max_rad:.3} rad, contacts={obstructed_contacts})"
    );

    let open_seconds = round_n(open_steps as f64 * DOOR_TIMESTEP_S, 1000.0);
    let close_seconds = round_n(close_steps as f64 * DOOR_TIMESTEP_S, 1000.0);
    let payload = serde_json::to_vec(&serde_json::json!({
        "openSeconds": open_seconds,
        "closeSeconds": close_seconds,
        "settledOpenRad": round_n(settled_open_rad, 10_000.0),
        "settledClosedRad": round_n(settled_closed_rad, 10_000.0),
        "obstructedMaxRad": round_n(obstructed_max_rad, 10_000.0),
        "obstructedContacts": obstructed_contacts,
    }))?;
    Ok(DoorActuationEvidence {
        open_seconds,
        close_seconds,
        settled_open_rad: round_n(settled_open_rad, 10_000.0),
        settled_closed_rad: round_n(settled_closed_rad, 10_000.0),
        obstructed_max_rad: round_n(obstructed_max_rad, 10_000.0),
        obstructed_contacts,
        obstructed_stalled,
        digest: digest(&payload),
    })
}

fn run_two_arm_mode(
    assets: &Assets,
    mode: TwoArmMode,
) -> Result<(TwoArmOutcome, two_arm_cell::Measurements, String)> {
    let cell_id = match mode {
        TwoArmMode::Overlapped => "controller-two-arm-overlapped",
        TwoArmMode::Sequential => "controller-two-arm-sequential",
        TwoArmMode::Conflict => "controller-two-arm-conflict",
    };
    let definition = two_arm_cell::define(
        assets,
        "plan24-controller".to_owned(),
        cell_id.to_owned(),
        TwoArmStation { mode },
    )?;
    let mut host = StationHost::<DenseStation<TwoArmCore>>::default();
    host.handle(
        assets,
        Command::Open {
            cell: cell_id.to_owned(),
            opening: Opening::Create { definition },
        },
    )?;
    host.handle(
        assets,
        Command::Start {
            cell: cell_id.to_owned(),
            attempt_id: format!("{cell_id}-attempt"),
            task: TwoArmTask::TwoArmSwap,
        },
    )?;

    let mut last_report: Option<(two_arm_cell::Measurements, String)> = None;
    let mut final_outcome: Option<TwoArmOutcome> = None;
    for _ in 0..80 {
        let reply = host.handle(
            assets,
            Command::Advance {
                cell: cell_id.to_owned(),
                steps: 500,
            },
        )?;
        match reply {
            Reply::Advanced {
                stop,
                segment,
                outcome,
                ..
            } => {
                if let Some(sample) = segment.content.samples.last()
                    && let Some(report) = &sample.report
                {
                    let raw = serde_json::to_vec(report)?;
                    last_report = Some(((*report.measurements).clone(), digest(&raw)));
                }
                if matches!(stop, Stopped::Terminal) {
                    final_outcome = outcome;
                    break;
                }
            }
            _ => anyhow::bail!("unexpected two-arm reply during advance"),
        }
    }
    let _ = host.handle(
        assets,
        Command::Dispose {
            cell: cell_id.to_owned(),
        },
    );
    let outcome = final_outcome.context("coupled two-arm cell did not reach terminal outcome")?;
    let (measurements, rep_digest) =
        last_report.context("coupled two-arm cell emitted no terminal report")?;
    Ok((outcome, measurements, rep_digest))
}

/// Runs real 500 Hz MuJoCo coupled two-arm swap (`overlapped`) and simultaneous
/// mouth-entry collision (`conflict`) verification on `two-arm-workcell`.
pub fn run_coupled_two_arm_probe(assets: &Assets) -> Result<TwoArmCoupledEvidence> {
    let (overlapped_out, ov, ov_digest) = run_two_arm_mode(assets, TwoArmMode::Overlapped)?;
    ensure!(
        matches!(overlapped_out, TwoArmOutcome::Completed { .. }),
        "Expected coupled two-arm overlapped swap to complete cleanly"
    );
    let (conflict_out, cf, cf_digest) = run_two_arm_mode(assets, TwoArmMode::Conflict)?;
    let conflict_detected = matches!(conflict_out, TwoArmOutcome::Failed { .. })
        && (cf.arm_to_arm_contacts + cf.tray_to_tray_contacts) > 0;
    ensure!(
        conflict_detected,
        "Expected coupled two-arm conflict mode to detect physical collision"
    );
    Ok(TwoArmCoupledEvidence {
        overlapped_cycle_seconds: round_n(ov.cycle_seconds, 100.0),
        overlapped_interlock_wait_s: round_n(ov.c1_interlock_wait_s, 100.0),
        overlapped_min_arm_mm: round_n(ov.min_arm_to_arm_mm, 10.0),
        overlapped_min_tray_mm: round_n(ov.min_tray_to_tray_mm, 10.0),
        overlapped_contacts: ov.arm_to_arm_contacts + ov.tray_to_tray_contacts,
        overlapped_digest: ov_digest,
        conflict_detected,
        conflict_min_arm_mm: round_n(cf.min_arm_to_arm_mm, 10.0),
        conflict_contacts: cf.arm_to_arm_contacts + cf.tray_to_tray_contacts,
        conflict_max_force_n: round_n(cf.max_inter_arm_contact_n, 10.0),
        conflict_digest: cf_digest,
    })
}

/// Thermal summary recorded on a completed or interrupted oven/tray transfer.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveThermalSummary {
    pub tray_temp_c: f64,
    pub oven_chamber_c: f64,
    pub oven_chamber_drop_c: f64,
    pub hot_tray: bool,
    pub hot_grip_exceeded: bool,
    pub door_actuation_seconds: f64,
}

/// Live thermal state of the oven chamber and every mould group in the cell.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThermalWorld {
    pub oven_chamber_c: f64,
    pub oven_door_rad: f64,
    pub door_cycles: u64,
    pub last_door_drop_c: f64,
    pub tray_temps_c: BTreeMap<u8, f64>,
}

impl ThermalWorld {
    pub fn new(mould_groups: impl IntoIterator<Item = u8>) -> Self {
        let tray_temps_c = mould_groups
            .into_iter()
            .map(|group| (group, AMBIENT_TEMP_C))
            .collect();
        Self {
            oven_chamber_c: AMBIENT_TEMP_C,
            oven_door_rad: 0.0,
            door_cycles: 0,
            last_door_drop_c: 0.0,
            tray_temps_c,
        }
    }

    pub fn tray_temp_c(&self, group: u8) -> f64 {
        self.tray_temps_c
            .get(&group)
            .copied()
            .unwrap_or(AMBIENT_TEMP_C)
    }

    /// Updates chamber and tray temperatures after a completed oven bake.
    pub fn apply_bake(
        &mut self,
        temperature_c: u32,
        program_seconds: u32,
        oven_groups: &[u8],
        door: &DoorActuationEvidence,
    ) {
        let target = f64::from(temperature_c);
        self.oven_door_rad = door.settled_closed_rad;
        self.oven_chamber_c = round_n(target, 10.0);
        let factor = 1.0 - (-f64::from(program_seconds) / TRAY_BAKE_TAU_S).exp();
        for &group in oven_groups {
            let current = self.tray_temp_c(group);
            let next = current + (target - current) * factor;
            self.tray_temps_c.insert(group, round_n(next, 10.0));
        }
    }

    /// Models oven door opening/closing heat loss and hot-tray cooling during
    /// a completed or interrupted cobot move involving the oven.
    pub fn apply_oven_move(
        &mut self,
        group: u8,
        door_open_window_s: f64,
        carry_seconds: f64,
        door: &DoorActuationEvidence,
    ) -> MoveThermalSummary {
        let actuation_s = round_n(door.open_seconds + door.close_seconds, 1000.0);
        let total_open_s = (door_open_window_s.max(0.0) + actuation_s).max(0.0);
        let chamber_before = self.oven_chamber_c;
        let drop = (chamber_before - AMBIENT_TEMP_C)
            * (1.0 - (-total_open_s / DOOR_INFILTRATION_TAU_S).exp());
        let chamber_after = (chamber_before - drop).max(AMBIENT_TEMP_C);
        self.oven_chamber_c = round_n(chamber_after, 10.0);
        self.last_door_drop_c = round_n(drop, 10.0);
        self.oven_door_rad = door.settled_closed_rad;
        self.door_cycles += 1;

        let pickup_temp = self.tray_temp_c(group);
        let hot_tray = pickup_temp >= HOT_TRAY_THRESHOLD_C;
        let cooled = AMBIENT_TEMP_C
            + (pickup_temp - AMBIENT_TEMP_C)
                * (-carry_seconds.max(0.0) / TRAY_TRANSIT_COOL_TAU_S).exp();
        let final_tray_c = round_n(cooled, 10.0);
        self.tray_temps_c.insert(group, final_tray_c);

        MoveThermalSummary {
            tray_temp_c: final_tray_c,
            oven_chamber_c: self.oven_chamber_c,
            oven_chamber_drop_c: self.last_door_drop_c,
            hot_tray,
            hot_grip_exceeded: hot_tray && carry_seconds > MAX_HOT_GRIP_SECONDS,
            door_actuation_seconds: actuation_s,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_door() -> DoorActuationEvidence {
        DoorActuationEvidence {
            open_seconds: 1.42,
            close_seconds: 1.38,
            settled_open_rad: 1.81,
            settled_closed_rad: 0.01,
            obstructed_max_rad: 0.62,
            obstructed_contacts: 140,
            obstructed_stalled: true,
            digest: "0".repeat(64),
        }
    }

    #[test]
    fn bake_heats_oven_trays_and_retrieval_tracks_hot_tray_and_door_drop() {
        let door = sample_door();
        let mut world = ThermalWorld::new(1..=4);
        assert_eq!(world.tray_temp_c(1), AMBIENT_TEMP_C);

        world.apply_bake(180, 900, &[1], &door);
        assert!(world.tray_temp_c(1) > 175.0);
        assert_eq!(world.tray_temp_c(2), AMBIENT_TEMP_C);

        let summary = world.apply_oven_move(1, 14.0, 22.0, &door);
        assert!(summary.hot_tray);
        assert!(!summary.hot_grip_exceeded);
        assert!(summary.oven_chamber_drop_c > 25.0);
        assert!(summary.tray_temp_c < 179.0 && summary.tray_temp_c > 140.0);
        assert_eq!(world.door_cycles, 1);

        let long_grip = world.apply_oven_move(1, 10.0, 75.0, &door);
        assert!(long_grip.hot_tray);
        assert!(long_grip.hot_grip_exceeded);
    }
}
