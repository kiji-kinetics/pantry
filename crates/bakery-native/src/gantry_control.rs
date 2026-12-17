//! Plan 24 ceiling gantry trajectory planner, quintic interpolator, fault
//! monitors, and post-release settled receipt verification for 1–4 tray shifts.
use anyhow::{Result, bail, ensure};
use serde::{Deserialize, Serialize};

use crate::native::{GantryControl, GantryEngine, GantryMeasurement, MAX_TRAYS, RACK_SLOT_NUMBERS};

pub const GRASP_OFFSET_Y: f64 = -0.148;
pub const GRASP_SEAT_DZ: f64 = -0.001;
pub const GRASP_CLEAR_DZ: f64 = -0.008;
pub const GRASP_CLEAR_TOP_RAIL_DZ: f64 = -0.008;
pub const GRASP_LIFT_DZ: f64 = 0.020;
pub const GRASP_PLACE_LIFT_TOP_RAIL_DZ: f64 = 0.010;
pub const GRASP_PICK_LIFT_TOP_RAIL_DZ: f64 = 0.010;
pub const PRE_ENTRY_DY: f64 = -0.405;
pub const TRANSIT_Z_M: f64 = 1.520;
pub const RAIL_X_OFFSET_M: f64 = 0.200;

pub const CLAMP_OPEN_M: f64 = 0.032;
pub const CLAMP_OPEN_TOP_RAIL_CLEAR_M: f64 = 0.032;
pub const CLAMP_OPEN_TOP_RAIL_SEAT_M: f64 = 0.026;
pub const CLAMP_CLOSE_M: f64 = -0.003;
pub const DOOR_OPEN_DEG: f64 = 104.0;
pub const DOOR_CLOSED_DEG: f64 = 0.0;
pub const BAKE_FAN_RAD_S: f64 = 155.0;
pub const BAKE_DAMPER_DEG: f64 = 32.0;
pub const BAKE_DWELL_S: f64 = 2.5;
pub const SETTLE_MARGIN_S: f64 = 0.8;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Mount {
    OptionA1,
    OptionA2,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Mode {
    FullBakeCycle,
    LoadOven,
    UnloadToRack,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum DoorActuation {
    #[default]
    Motorized,
    RobotArm,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Fault {
    None,
    ClosedDoor,
    BlockedRack,
    LostGrip,
}

/// Assignment of one physical tray to an oven rail (`1..=4`) and cooling rack
/// slot (`5..=8`) in a 1–4 tray Plan 24 shift.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TrayAssignment {
    pub tray_index: usize,
    pub oven_rail: u8,
    pub rack_slot: u8,
}

/// Returns the ordered tray assignments for a 1–4 tray shift.
///
/// Single-tray shifts keep the classic Rail #2 -> Rack Slot #7 path. Multi-tray
/// shifts load oven rails bottom-up (`1..=n`), bake all trays together, and
/// unload oven rails top-down (`n..=1`) onto cooling rack slots bottom-up
/// (`5..=5+n-1`) so every insertion and extraction has open headroom above it.
pub fn shift_assignments(tray_count: u8) -> Vec<TrayAssignment> {
    if tray_count <= 1 {
        return vec![TrayAssignment {
            tray_index: 0,
            oven_rail: 2,
            rack_slot: 7,
        }];
    }
    let n = tray_count.min(MAX_TRAYS as u8);
    (0..n as usize)
        .map(|i| TrayAssignment {
            tray_index: i,
            oven_rail: (i + 1) as u8,
            rack_slot: 5 + (n - 1 - i as u8),
        })
        .collect()
}

pub fn rack_slot_index(slot: u8) -> usize {
    RACK_SLOT_NUMBERS
        .iter()
        .position(|&n| n == slot)
        .unwrap_or(2)
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct GantrySetup {
    pub initial_state: Vec<f64>,
    pub q_stow: [f64; 6],
    pub q_drop: [f64; 6],
    pub q_seed: [f64; 6],
    pub prep_tray_pos: [f64; 3],
    pub oven_rail2_pos: [f64; 3],
    pub oven_rail_positions: [[f64; 3]; MAX_TRAYS],
    pub cooling_slot7_pos: [f64; 3],
    pub cooling_slot_positions: [[f64; 3]; MAX_TRAYS],
    pub tray_park_positions: [[f64; 3]; MAX_TRAYS],
    pub rail_travel_range: [f64; 2],
    pub obstacle_parked_pos: [f64; 3],
    pub obstacle_blocked_pos: [f64; 3],
    pub visual_glb_sha256: String,
}

impl GantrySetup {
    pub fn oven_rail_pos(&self, rail: u8) -> [f64; 3] {
        let idx = rail.saturating_sub(1).min((MAX_TRAYS - 1) as u8) as usize;
        self.oven_rail_positions[idx]
    }

    pub fn cooling_slot_pos(&self, slot: u8) -> [f64; 3] {
        self.cooling_slot_positions[rack_slot_index(slot)]
    }
}

/// The task that a phase of the plan serves. `label` is its name on the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PhaseTask {
    LoadOven,
    BakeCycle,
    UnloadToRack,
}

impl PhaseTask {
    pub fn label(self) -> &'static str {
        match self {
            Self::LoadOven => "load-oven",
            Self::BakeCycle => "bake-cycle",
            Self::UnloadToRack => "unload-to-rack",
        }
    }
}

/// Explicit servo compliance mode for a motion phase (never inferred from
/// human-readable display labels).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ControlMode {
    Stiff,
    Compliant,
}

/// Carrying transit direction along the overhead rail.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TransitKind {
    None,
    PrepToOven,
    OvenToRack,
}

#[derive(Clone, Debug)]
pub struct Phase {
    pub task: PhaseTask,
    pub label: String,
    pub duration_s: f64,
    pub rail_x0: f64,
    pub rail_x1: f64,
    pub q_waypoints: Vec<[f64; 6]>,
    pub clamp_m0: f64,
    pub clamp_m1: f64,
    pub door_deg0: f64,
    pub door_deg: f64,
    pub fan_rad_s: f64,
    pub damper_deg: f64,
    pub control_mode: ControlMode,
    pub require_door_open: bool,
    pub transit: TransitKind,
    pub active_tray: usize,
    pub stage_prep_tray: Option<usize>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StationReceipt {
    pub station: String,
    #[serde(default)]
    pub tray_index: usize,
    pub pos_err_mm: f64,
    pub max_tilt_deg: f64,
    pub speed_m_s: f64,
    pub oven_rail2_touch_n: f64,
    pub rack_slot7_contacts: usize,
    pub gripper_released: bool,
    pub passed: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Measurements {
    pub elapsed_s: f64,
    pub max_tray_tilt_deg: f64,
    pub unexpected_arm_contacts: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub oven_receipt: Option<StationReceipt>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rack_receipt: Option<StationReceipt>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub oven_receipts: Vec<StationReceipt>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rack_receipts: Vec<StationReceipt>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Failure {
    OvenDoorClosed,
    RackSlotBlocked,
    TrayDropped,
    UnexpectedArmContact,
    OvenReceiptFailed,
    RackReceiptFailed,
    /// The controller could not complete a step.
    ExecutionError,
}

fn tray_disposition_from_contacts(
    mode: Mode,
    assignment: TrayAssignment,
    m: &GantryMeasurement,
) -> &'static str {
    let idx = assignment.tray_index;
    let rail_idx = assignment.oven_rail.saturating_sub(1) as usize;
    let slot_idx = rack_slot_index(assignment.rack_slot);
    let gripped =
        m.gripper_tray_contacts[idx] > 0 && m.clamp_m < 0.025 && m.tray_tilts_deg[idx] <= 25.0;
    if gripped {
        return "gripped";
    }
    let settled = m.gripper_tray_contacts[idx] == 0
        && m.tray_tilts_deg[idx] <= 3.5
        && m.tray_speeds_m_s[idx] <= 0.02;
    if !settled {
        return "unknown";
    }
    let on_prep = m.tray_prep_contacts[idx] >= 2;
    let on_oven = m.tray_oven_contacts[idx][rail_idx] >= 2;
    let on_rack = m.tray_rack_contacts[idx][slot_idx] >= 2;
    match mode {
        Mode::LoadOven => {
            if on_prep {
                "source"
            } else if on_oven {
                "destination"
            } else {
                "unknown"
            }
        }
        Mode::UnloadToRack => {
            if on_oven {
                "source"
            } else if on_rack {
                "destination"
            } else {
                "unknown"
            }
        }
        Mode::FullBakeCycle => {
            if on_prep {
                "source"
            } else if on_rack {
                "destination"
            } else {
                "unknown"
            }
        }
    }
}

impl Failure {
    /// Derives the physical tray disposition from measured contacts, clamp
    /// opening, and tray pose rather than hardcoding a location per failure
    /// reason.
    pub fn derive_disposition(
        self,
        mode: Mode,
        active_tray: usize,
        m: &GantryMeasurement,
        assignments: &[TrayAssignment],
    ) -> &'static str {
        match self {
            Self::TrayDropped
            | Self::UnexpectedArmContact
            | Self::OvenReceiptFailed
            | Self::RackReceiptFailed
            | Self::ExecutionError => return "unknown",
            Self::OvenDoorClosed | Self::RackSlotBlocked => {}
        }

        let Some(active) = assignments
            .iter()
            .copied()
            .find(|a| a.tray_index == active_tray)
        else {
            return "unknown";
        };
        let disp = tray_disposition_from_contacts(mode, active, m);
        if assignments.len() > 1 {
            for &other in assignments {
                if other.tray_index != active_tray
                    && tray_disposition_from_contacts(mode, other, m) != disp
                {
                    return "unknown";
                }
            }
        }
        disp
    }
}

pub struct Plan {
    pub phases: Vec<Phase>,
    pub assignments: Vec<TrayAssignment>,
    pub first_transit_tray: usize,
    pub total_s: f64,
    pub start_rail_x: f64,
    pub start_q: [f64; 6],
    pub start_clamp_m: f64,
    pub start_door_deg: f64,
    pub start_tray_positions: [[f64; 3]; MAX_TRAYS],
    pub obstacle_target_pos: [f64; 3],
}

fn quintic(u: f64) -> (f64, f64) {
    let u = u.clamp(0.0, 1.0);
    let u2 = u * u;
    let u3 = u2 * u;
    let s = 10.0 * u3 - 15.0 * u3 * u + 6.0 * u3 * u2;
    let ds = 30.0 * u2 - 60.0 * u3 + 30.0 * u2 * u2;
    (s, ds)
}

fn dist3(a: [f64; 3], b: [f64; 3]) -> f64 {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let dz = b[2] - a[2];
    (dx * dx + dy * dy + dz * dz).sqrt()
}

fn plan_cartesian_knots(
    engine: &mut GantryEngine,
    rail_x: f64,
    p0: [f64; 3],
    p1: [f64; 3],
    q_start: [f64; 6],
) -> Result<Vec<[f64; 6]>> {
    let step_m = 0.018;
    let d = dist3(p0, p1);
    let n_segs = ((d / step_m).ceil() as usize).max(1);
    let mut knots = Vec::with_capacity(n_segs + 1);
    knots.push(q_start);
    let mut q_cur = q_start;
    for i in 1..=n_segs {
        let f = i as f64 / n_segs as f64;
        let pt = [
            p0[0] + (p1[0] - p0[0]) * f,
            p0[1] + (p1[1] - p0[1]) * f,
            p0[2] + (p1[2] - p0[2]) * f,
        ];
        let (q_next, pos_err, rot_err) = engine.solve_level_ik(rail_x, pt, q_cur)?;
        ensure!(
            pos_err <= 0.005 && rot_err <= 1.0,
            "Level-tray IK missed at rx={rail_x:+.3}: pos_err={:.2}mm rot_err={rot_err:.2}deg",
            pos_err * 1000.0
        );
        knots.push(q_next);
        q_cur = q_next;
    }
    Ok(knots)
}

#[derive(Clone, Copy)]
struct StationClearance {
    clamp_open_clear: f64,
    clamp_open_seat: f64,
    clear_dz: f64,
    pick_lift_dz: f64,
    place_lift_dz: f64,
}

impl StationClearance {
    const NOMINAL: Self = Self {
        clamp_open_clear: CLAMP_OPEN_M,
        clamp_open_seat: CLAMP_OPEN_M,
        clear_dz: GRASP_CLEAR_DZ,
        pick_lift_dz: GRASP_LIFT_DZ,
        place_lift_dz: GRASP_LIFT_DZ,
    };

    /// Maruzen MBCO-4ME Rail #4 has 65 mm headroom below the chamber roof, so
    /// top-rail picks and places use quintic clamp tracking and distinct
    /// pick/place lift heights so both the tray rim and oven roof stay clear.
    const TOP_OVEN_RAIL: Self = Self {
        clamp_open_clear: CLAMP_OPEN_TOP_RAIL_CLEAR_M,
        clamp_open_seat: CLAMP_OPEN_TOP_RAIL_SEAT_M,
        clear_dz: GRASP_CLEAR_TOP_RAIL_DZ,
        pick_lift_dz: GRASP_PICK_LIFT_TOP_RAIL_DZ,
        place_lift_dz: GRASP_PLACE_LIFT_TOP_RAIL_DZ,
    };

    fn for_oven_rail(rail: u8) -> Self {
        if rail == 4 {
            Self::TOP_OVEN_RAIL
        } else {
            Self::NOMINAL
        }
    }
}

struct Builder<'a> {
    engine: &'a mut GantryEngine,
    transit_y: f64,
}

impl<'a> Builder<'a> {
    #[allow(clippy::too_many_arguments)]
    fn stroke(
        &mut self,
        task: PhaseTask,
        label: String,
        duration_s: f64,
        rx: f64,
        p0: [f64; 3],
        p1: [f64; 3],
        q_start: [f64; 6],
        clamp_m: f64,
        door_deg: f64,
        control_mode: ControlMode,
        require_door_open: bool,
        active_tray: usize,
    ) -> Result<(Phase, [f64; 6])> {
        self.stroke_clamp(
            task,
            label,
            duration_s,
            rx,
            p0,
            p1,
            q_start,
            clamp_m,
            clamp_m,
            door_deg,
            control_mode,
            require_door_open,
            active_tray,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn stroke_clamp(
        &mut self,
        task: PhaseTask,
        label: String,
        duration_s: f64,
        rx: f64,
        p0: [f64; 3],
        p1: [f64; 3],
        q_start: [f64; 6],
        clamp_m0: f64,
        clamp_m1: f64,
        door_deg: f64,
        control_mode: ControlMode,
        require_door_open: bool,
        active_tray: usize,
    ) -> Result<(Phase, [f64; 6])> {
        let knots = plan_cartesian_knots(self.engine, rx, p0, p1, q_start)?;
        let q_end = *knots.last().unwrap();
        Ok((
            Phase {
                task,
                label,
                duration_s,
                rail_x0: rx,
                rail_x1: rx,
                q_waypoints: knots,
                clamp_m0,
                clamp_m1,
                door_deg0: door_deg,
                door_deg,
                fan_rad_s: 0.0,
                damper_deg: 0.0,
                control_mode,
                require_door_open,
                transit: TransitKind::None,
                active_tray,
                stage_prep_tray: None,
            },
            q_end,
        ))
    }

    #[allow(clippy::too_many_arguments)]
    fn hold(
        task: PhaseTask,
        label: String,
        duration_s: f64,
        rx: f64,
        q: [f64; 6],
        clamp_m: f64,
        door_deg: f64,
        fan_rad_s: f64,
        damper_deg: f64,
        control_mode: ControlMode,
        require_door_open: bool,
        active_tray: usize,
    ) -> Phase {
        Phase {
            task,
            label,
            duration_s,
            rail_x0: rx,
            rail_x1: rx,
            q_waypoints: vec![q, q],
            clamp_m0: clamp_m,
            clamp_m1: clamp_m,
            door_deg0: door_deg,
            door_deg,
            fan_rad_s,
            damper_deg,
            control_mode,
            require_door_open,
            transit: TransitKind::None,
            active_tray,
            stage_prep_tray: None,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn joint_move(
        task: PhaseTask,
        label: String,
        duration_s: f64,
        rx0: f64,
        rx1: f64,
        q0: [f64; 6],
        q1: [f64; 6],
        clamp_m: f64,
        door_deg: f64,
        fan_rad_s: f64,
        damper_deg: f64,
        transit: TransitKind,
        active_tray: usize,
        stage_prep_tray: Option<usize>,
    ) -> Phase {
        Phase {
            task,
            label,
            duration_s,
            rail_x0: rx0,
            rail_x1: rx1,
            q_waypoints: vec![q0, q1],
            clamp_m0: clamp_m,
            clamp_m1: clamp_m,
            door_deg0: door_deg,
            door_deg,
            fan_rad_s,
            damper_deg,
            control_mode: ControlMode::Stiff,
            require_door_open: false,
            transit,
            active_tray,
            stage_prep_tray,
        }
    }

    /// Computes a collision-free, kinematically guaranteed waypoint alongside
    /// the MBCO-4ME door handle at `theta_deg` (`0`, `52`, or `104` deg). Every
    /// waypoint keeps `ee_y` inside FR10's verified `[-0.54, -0.41]` corridor,
    /// `left_fork_x` strictly `+X` of the door panel, and `rx = ee_x + 0.20`.
    fn handle_sweep_pose(theta_deg: f64) -> (f64, [f64; 3]) {
        let th = theta_deg.to_radians();
        let left_fork_x = if theta_deg <= 52.0 {
            let u = (theta_deg / 52.0).clamp(0.0, 1.0);
            0.85 + (0.68 - 0.85) * u
        } else {
            let u = ((theta_deg - 52.0) / 52.0).clamp(0.0, 1.0);
            0.68 + (0.40 - 0.68) * u
        };
        let ee_x = left_fork_x + 0.14;
        let ee_y = -0.41 - 0.13 * th.sin().clamp(0.0, 1.0);
        let ee_z = 1.24;
        let rx = (ee_x + RAIL_X_OFFSET_M).clamp(-1.05, 1.65);
        (rx, [ee_x, ee_y, ee_z])
    }

    /// Opt-in robot-arm door actuation skill: approaches the oven handle
    /// empty-handed, turns the latch, sweeps smoothly in two linear rail+arm
    /// segments along the door swing arc (`theta0_deg -> 52 -> theta1_deg`),
    /// and retracts cleanly to `q_return_transit` at `rx_return`.
    #[allow(clippy::too_many_arguments)]
    fn actuate_oven_door(
        &mut self,
        task: PhaseTask,
        label_verb: &str,
        rx_start: f64,
        q_start: [f64; 6],
        rx_return: f64,
        q_return_transit: [f64; 6],
        theta0_deg: f64,
        theta1_deg: f64,
        active_tray: usize,
    ) -> Result<(Vec<Phase>, [f64; 6])> {
        let mut phases = Vec::new();
        let (rx0, p0) = Self::handle_sweep_pose(theta0_deg);
        let (q_approach, perr0, rerr0) = self.engine.solve_level_ik(rx0, p0, q_start)?;
        ensure!(
            perr0 <= 0.005 && rerr0 <= 1.2,
            "Door approach IK failed at theta={theta0_deg:.1}: pos={:.2}mm rot={rerr0:.2}deg",
            perr0 * 1000.0
        );
        phases.push(Self::joint_move(
            task,
            format!("Oven Door (Robot Arm): Approach Handle to {label_verb}"),
            ((rx0 - rx_start).abs() / 0.50).max(1.3),
            rx_start,
            rx0,
            q_start,
            q_approach,
            CLAMP_OPEN_M,
            theta0_deg,
            0.0,
            0.0,
            TransitKind::None,
            active_tray,
            None,
        ));

        let mid_deg = 0.5 * (theta0_deg + theta1_deg);
        let segments = [(theta0_deg, mid_deg), (mid_deg, theta1_deg)];
        let mut q_cur = q_approach;
        let mut rx_last = rx0;
        for (seg_idx, (a_deg, b_deg)) in segments.iter().copied().enumerate() {
            let (rxa, pa) = Self::handle_sweep_pose(a_deg);
            let (rxb, pb) = Self::handle_sweep_pose(b_deg);
            let n_sub = 6usize;
            let mut knots = Vec::with_capacity(n_sub + 1);
            knots.push(q_cur);
            for i in 1..=n_sub {
                let u = i as f64 / n_sub as f64;
                let rx_u = rxa + (rxb - rxa) * u;
                let pt = [
                    pa[0] + (pb[0] - pa[0]) * u,
                    pa[1] + (pb[1] - pa[1]) * u,
                    pa[2] + (pb[2] - pa[2]) * u,
                ];
                let (q_next, perr, rerr) = self.engine.solve_level_ik(rx_u, pt, q_cur)?;
                ensure!(
                    perr <= 0.005 && rerr <= 1.2,
                    "Door arc IK failed at seg={seg_idx} u={u:.2}: pos={:.2}mm rot={rerr:.2}deg",
                    perr * 1000.0
                );
                knots.push(q_next);
                q_cur = q_next;
            }
            phases.push(Phase {
                task,
                label: format!("Oven Door (Robot Arm): Sweep {label_verb} ({}/2)", seg_idx + 1),
                duration_s: 1.4,
                rail_x0: rxa,
                rail_x1: rxb,
                q_waypoints: knots,
                clamp_m0: CLAMP_OPEN_M,
                clamp_m1: CLAMP_OPEN_M,
                door_deg0: a_deg,
                door_deg: b_deg,
                fan_rad_s: 0.0,
                damper_deg: 0.0,
                control_mode: ControlMode::Stiff,
                require_door_open: false,
                transit: TransitKind::None,
                active_tray,
                stage_prep_tray: None,
            });
            rx_last = rxb;
        }

        phases.push(Self::joint_move(
            task,
            format!("Oven Door (Robot Arm): Clear After {label_verb}"),
            ((rx_return - rx_last).abs() / 0.50).max(1.3),
            rx_last,
            rx_return,
            q_cur,
            q_return_transit,
            CLAMP_OPEN_M,
            theta1_deg,
            0.0,
            0.0,
            TransitKind::None,
            active_tray,
            None,
        ));
        Ok((phases, q_return_transit))
    }

    #[allow(clippy::too_many_arguments)]
    fn pick_at_station(
        &mut self,
        task: PhaseTask,
        prefix: &str,
        rx: f64,
        tray_pos: [f64; 3],
        q_from_transit: [f64; 6],
        door_deg: f64,
        require_door_open: bool,
        has_overhead_roof: bool,
        clearance: StationClearance,
        active_tray: usize,
    ) -> Result<(Vec<Phase>, [f64; 6])> {
        let p_transit = [tray_pos[0], self.transit_y, TRANSIT_Z_M];
        let y_grasp = tray_pos[1] + GRASP_OFFSET_Y;
        let pre_dy = if has_overhead_roof {
            PRE_ENTRY_DY
        } else {
            -0.205
        };
        let y_pre = self.transit_y.min(y_grasp + pre_dy);
        let z_clear = tray_pos[2] + clearance.clear_dz;
        let z_seat = tray_pos[2] + GRASP_SEAT_DZ;
        let z_lift = tray_pos[2] + clearance.pick_lift_dz;

        let p_align = [tray_pos[0], y_pre, z_clear];
        let p_under = [tray_pos[0], y_grasp, z_clear];
        let p_seat = [tray_pos[0], y_grasp, z_seat];
        let p_lift = [tray_pos[0], y_grasp, z_lift];
        let p_extract = [tray_pos[0], y_pre, z_lift];

        let mut phases = Vec::new();
        let mut q = q_from_transit;
        let (ph, qn) = self.stroke(
            task,
            format!("{prefix}: Descend to Fork Entry"),
            1.4,
            rx,
            p_transit,
            p_align,
            q,
            clearance.clamp_open_clear,
            door_deg,
            ControlMode::Stiff,
            require_door_open,
            active_tray,
        )?;
        phases.push(ph);
        q = qn;
        let (ph, qn) = self.stroke(
            task,
            format!("{prefix}: Insert Forks Under Tray"),
            1.6,
            rx,
            p_align,
            p_under,
            q,
            clearance.clamp_open_clear,
            door_deg,
            ControlMode::Compliant,
            require_door_open,
            active_tray,
        )?;
        phases.push(ph);
        q = qn;
        let (ph, qn) = self.stroke_clamp(
            task,
            format!("{prefix}: Seat Forks on Tray Deck"),
            0.6,
            rx,
            p_under,
            p_seat,
            q,
            clearance.clamp_open_clear,
            clearance.clamp_open_seat,
            door_deg,
            ControlMode::Compliant,
            require_door_open,
            active_tray,
        )?;
        phases.push(ph);
        q = qn;
        phases.push(Self::hold(
            task,
            format!("{prefix}: Clamp Tray Rim"),
            0.75,
            rx,
            q,
            CLAMP_CLOSE_M,
            door_deg,
            0.0,
            0.0,
            ControlMode::Compliant,
            require_door_open,
            active_tray,
        ));
        let (ph, qn) = self.stroke(
            task,
            format!("{prefix}: Lift Tray Off Ledges"),
            0.8,
            rx,
            p_seat,
            p_lift,
            q,
            CLAMP_CLOSE_M,
            door_deg,
            ControlMode::Stiff,
            require_door_open,
            active_tray,
        )?;
        phases.push(ph);
        q = qn;
        if has_overhead_roof {
            let (ph, qn) = self.stroke(
                task,
                format!("{prefix}: Extract Tray Level"),
                1.7,
                rx,
                p_lift,
                p_extract,
                q,
                CLAMP_CLOSE_M,
                door_deg,
                ControlMode::Stiff,
                require_door_open,
                active_tray,
            )?;
            phases.push(ph);
            q = qn;
            let (ph, qn) = self.stroke(
                task,
                format!("{prefix}: Raise to Transit Height"),
                1.4,
                rx,
                p_extract,
                p_transit,
                q,
                CLAMP_CLOSE_M,
                door_deg,
                ControlMode::Stiff,
                false,
                active_tray,
            )?;
            phases.push(ph);
            q = qn;
        } else {
            let p_hi_over = [tray_pos[0], y_grasp, TRANSIT_Z_M];
            let (ph, qn) = self.stroke(
                task,
                format!("{prefix}: Lift Clear to Transit Height"),
                1.5,
                rx,
                p_lift,
                p_hi_over,
                q,
                CLAMP_CLOSE_M,
                door_deg,
                ControlMode::Stiff,
                false,
                active_tray,
            )?;
            phases.push(ph);
            q = qn;
            let (ph, qn) = self.stroke(
                task,
                format!("{prefix}: Center for Rail Transit"),
                0.8,
                rx,
                p_hi_over,
                p_transit,
                q,
                CLAMP_CLOSE_M,
                door_deg,
                ControlMode::Stiff,
                false,
                active_tray,
            )?;
            phases.push(ph);
            q = qn;
        }
        Ok((phases, q))
    }

    #[allow(clippy::too_many_arguments)]
    fn place_at_station(
        &mut self,
        task: PhaseTask,
        prefix: &str,
        rx: f64,
        tray_pos: [f64; 3],
        q_from_transit: [f64; 6],
        door_deg: f64,
        require_door_open: bool,
        clearance: StationClearance,
        active_tray: usize,
    ) -> Result<(Vec<Phase>, [f64; 6])> {
        let p_transit = [tray_pos[0], self.transit_y, TRANSIT_Z_M];
        let y_grasp = tray_pos[1] + GRASP_OFFSET_Y;
        let y_pre = self.transit_y.min(y_grasp + PRE_ENTRY_DY);
        let z_lift = tray_pos[2] + clearance.place_lift_dz;
        let z_seat = tray_pos[2] + GRASP_SEAT_DZ;
        let z_clear = tray_pos[2] + clearance.clear_dz;

        let p_pre_hi = [tray_pos[0], y_pre, TRANSIT_Z_M];
        let p_align = [tray_pos[0], y_pre, z_lift];
        let p_insert = [tray_pos[0], y_grasp, z_lift];
        let p_seat = [tray_pos[0], y_grasp, z_seat];
        let p_clear = [tray_pos[0], y_grasp, z_clear];
        let p_retract = [tray_pos[0], y_pre, z_clear];

        let mut phases = Vec::new();
        let mut q = q_from_transit;
        if dist3(p_pre_hi, p_transit) > 1e-3 {
            let (ph, qn) = self.stroke(
                task,
                format!("{prefix}: Align Over Slot"),
                0.8,
                rx,
                p_transit,
                p_pre_hi,
                q,
                CLAMP_CLOSE_M,
                door_deg,
                ControlMode::Stiff,
                false,
                active_tray,
            )?;
            phases.push(ph);
            q = qn;
        }
        let (ph, qn) = self.stroke(
            task,
            format!("{prefix}: Lower Tray to Mouth"),
            1.4,
            rx,
            p_pre_hi,
            p_align,
            q,
            CLAMP_CLOSE_M,
            door_deg,
            ControlMode::Stiff,
            require_door_open,
            active_tray,
        )?;
        phases.push(ph);
        q = qn;
        let (ph, qn) = self.stroke(
            task,
            format!("{prefix}: Slide Tray Onto Rails"),
            1.8,
            rx,
            p_align,
            p_insert,
            q,
            CLAMP_CLOSE_M,
            door_deg,
            ControlMode::Compliant,
            require_door_open,
            active_tray,
        )?;
        phases.push(ph);
        q = qn;
        let (ph, qn) = self.stroke(
            task,
            format!("{prefix}: Settle Tray on Ledges"),
            0.8,
            rx,
            p_insert,
            p_seat,
            q,
            CLAMP_CLOSE_M,
            door_deg,
            ControlMode::Stiff,
            require_door_open,
            active_tray,
        )?;
        phases.push(ph);
        q = qn;
        phases.push(Self::hold(
            task,
            format!("{prefix}: Open Rim Clamp"),
            0.65,
            rx,
            q,
            clearance.clamp_open_seat,
            door_deg,
            0.0,
            0.0,
            ControlMode::Compliant,
            require_door_open,
            active_tray,
        ));
        let (ph, qn) = self.stroke_clamp(
            task,
            format!("{prefix}: Drop Forks Clear"),
            0.6,
            rx,
            p_seat,
            p_clear,
            q,
            clearance.clamp_open_seat,
            clearance.clamp_open_clear,
            door_deg,
            ControlMode::Stiff,
            require_door_open,
            active_tray,
        )?;
        phases.push(ph);
        q = qn;
        let (ph, qn) = self.stroke(
            task,
            format!("{prefix}: Retract Forks Out"),
            1.5,
            rx,
            p_clear,
            p_retract,
            q,
            clearance.clamp_open_clear,
            door_deg,
            ControlMode::Stiff,
            require_door_open,
            active_tray,
        )?;
        phases.push(ph);
        q = qn;
        let (ph, qn) = self.stroke(
            task,
            format!("{prefix}: Clear Above Door Zone"),
            1.2,
            rx,
            p_retract,
            p_pre_hi,
            q,
            CLAMP_OPEN_M,
            door_deg,
            ControlMode::Stiff,
            false,
            active_tray,
        )?;
        phases.push(ph);
        q = qn;
        if dist3(p_transit, p_pre_hi) > 1e-3 {
            let (ph, qn) = self.stroke(
                task,
                format!("{prefix}: Return to Transit Pose"),
                0.8,
                rx,
                p_pre_hi,
                p_transit,
                q,
                CLAMP_OPEN_M,
                door_deg,
                ControlMode::Stiff,
                false,
                active_tray,
            )?;
            phases.push(ph);
            q = qn;
        }
        Ok((phases, q))
    }
}

pub fn build_plan(
    engine: &mut GantryEngine,
    setup: &GantrySetup,
    mode: Mode,
    tray_count: u8,
    door_actuation: DoorActuation,
) -> Result<Plan> {
    let robot_arm_door = door_actuation == DoorActuation::RobotArm;
    let assignments = shift_assignments(tray_count);
    let multi = assignments.len() > 1;
    let rx_prep = setup.prep_tray_pos[0] + RAIL_X_OFFSET_M;
    let rx_oven = setup.oven_rail2_pos[0] + RAIL_X_OFFSET_M;
    let rx_rack = setup.cooling_slot7_pos[0] + RAIL_X_OFFSET_M;
    let transit_y = setup.oven_rail2_pos[1] + GRASP_OFFSET_Y + PRE_ENTRY_DY;

    let p_transit_prep = [setup.prep_tray_pos[0], transit_y, TRANSIT_Z_M];
    let (q_transit, perr, rerr) = engine.solve_level_ik(rx_prep, p_transit_prep, setup.q_seed)?;
    ensure!(
        perr <= 0.004 && rerr <= 0.8,
        "Transit IK failed: pos_err={:.2}mm rot_err={rerr:.2}deg",
        perr * 1000.0
    );

    let mut b = Builder { engine, transit_y };
    let mut phases = Vec::new();

    if matches!(mode, Mode::LoadOven | Mode::FullBakeCycle) {
        let first_tray = assignments[0].tray_index;
        phases.push(Builder::joint_move(
            PhaseTask::LoadOven,
            "Prep: Tilt Shoulder Clear of Rail".into(),
            0.7,
            rx_prep,
            rx_prep,
            setup.q_stow,
            setup.q_drop,
            CLAMP_OPEN_M,
            DOOR_CLOSED_DEG,
            0.0,
            0.0,
            TransitKind::None,
            first_tray,
            None,
        ));
        phases.push(Builder::joint_move(
            PhaseTask::LoadOven,
            "Prep: Unfold to Level Carry Pose".into(),
            1.4,
            rx_prep,
            rx_prep,
            setup.q_drop,
            q_transit,
            CLAMP_OPEN_M,
            DOOR_CLOSED_DEG,
            0.0,
            0.0,
            TransitKind::None,
            first_tray,
            None,
        ));

        let mut q = q_transit;
        if robot_arm_door {
            let (open_phases, q_after_open) = b.actuate_oven_door(
                PhaseTask::LoadOven,
                "Open",
                rx_prep,
                q,
                rx_prep,
                q_transit,
                DOOR_CLOSED_DEG,
                DOOR_OPEN_DEG,
                first_tray,
            )?;
            phases.extend(open_phases);
            q = q_after_open;
        }
        let total_trays = assignments.len();
        for (idx, a) in assignments.iter().enumerate() {
            let prep_prefix = if multi {
                format!("Prep [Tray {}/{}]", idx + 1, total_trays)
            } else {
                "Prep".to_owned()
            };
            let oven_prefix = if multi {
                format!(
                    "Oven Rail #{} [Tray {}/{}]",
                    a.oven_rail,
                    idx + 1,
                    total_trays
                )
            } else {
                "Oven".to_owned()
            };
            let pick_door_deg = if idx == 0 && !robot_arm_door {
                DOOR_CLOSED_DEG
            } else {
                DOOR_OPEN_DEG
            };
            let (pick_prep, q_after_pick) = b.pick_at_station(
                PhaseTask::LoadOven,
                &prep_prefix,
                rx_prep,
                setup.prep_tray_pos,
                q,
                pick_door_deg,
                false,
                false,
                StationClearance::NOMINAL,
                a.tray_index,
            )?;
            phases.extend(pick_prep);

            let glide_dur = ((rx_oven - rx_prep).abs() / 0.38).max(2.8);
            let glide_label = if multi {
                format!(
                    "Overhead Rail: Prep -> Oven Rail #{} (Tray {}/{})",
                    a.oven_rail,
                    idx + 1,
                    total_trays
                )
            } else {
                "Overhead Rail: Prep -> Oven (Open Door)".to_owned()
            };
            phases.push(Builder::joint_move(
                PhaseTask::LoadOven,
                glide_label,
                glide_dur,
                rx_prep,
                rx_oven,
                q_after_pick,
                q_transit,
                CLAMP_CLOSE_M,
                DOOR_OPEN_DEG,
                0.0,
                0.0,
                TransitKind::PrepToOven,
                a.tray_index,
                None,
            ));

            let (place_oven, q_after_place) = b.place_at_station(
                PhaseTask::LoadOven,
                &oven_prefix,
                rx_oven,
                setup.oven_rail_pos(a.oven_rail),
                q_transit,
                DOOR_OPEN_DEG,
                true,
                StationClearance::for_oven_rail(a.oven_rail),
                a.tray_index,
            )?;
            phases.extend(place_oven);
            q = q_after_place;

            if let Some(next_a) = assignments.get(idx + 1) {
                let return_dur = ((rx_oven - rx_prep).abs() / 0.55).max(1.9);
                phases.push(Builder::joint_move(
                    PhaseTask::LoadOven,
                    format!(
                        "Overhead Rail: Oven -> Prep (Stage Tray {}/{})",
                        idx + 2,
                        total_trays
                    ),
                    return_dur,
                    rx_oven,
                    rx_prep,
                    q,
                    q_transit,
                    CLAMP_OPEN_M,
                    DOOR_OPEN_DEG,
                    0.0,
                    0.0,
                    TransitKind::None,
                    next_a.tray_index,
                    Some(next_a.tray_index),
                ));
                q = q_transit;
            }
        }

        let last_tray = assignments.last().unwrap().tray_index;
        if robot_arm_door {
            let (close_phases, q_after_close) = b.actuate_oven_door(
                PhaseTask::LoadOven,
                "Close",
                rx_oven,
                q,
                rx_oven,
                q_transit,
                DOOR_OPEN_DEG,
                DOOR_CLOSED_DEG,
                last_tray,
            )?;
            phases.extend(close_phases);
            q = q_after_close;
        }
        phases.push(Builder::hold(
            PhaseTask::LoadOven,
            "Oven: Close Door & Start Convection".into(),
            1.4,
            rx_oven,
            q,
            CLAMP_OPEN_M,
            DOOR_CLOSED_DEG,
            BAKE_FAN_RAD_S,
            BAKE_DAMPER_DEG,
            ControlMode::Stiff,
            false,
            last_tray,
        ));
        phases.push(Builder::joint_move(
            PhaseTask::LoadOven,
            "Oven: Fold Elbow Below Rail".into(),
            1.2,
            rx_oven,
            rx_oven,
            q,
            setup.q_drop,
            CLAMP_OPEN_M,
            DOOR_CLOSED_DEG,
            BAKE_FAN_RAD_S,
            BAKE_DAMPER_DEG,
            TransitKind::None,
            last_tray,
            None,
        ));
        phases.push(Builder::joint_move(
            PhaseTask::LoadOven,
            "Oven: Stow Flat Under Ceiling Rail".into(),
            0.7,
            rx_oven,
            rx_oven,
            setup.q_drop,
            setup.q_stow,
            CLAMP_OPEN_M,
            DOOR_CLOSED_DEG,
            BAKE_FAN_RAD_S,
            BAKE_DAMPER_DEG,
            TransitKind::None,
            last_tray,
            None,
        ));
    }

    if mode == Mode::FullBakeCycle {
        let bake_label = if multi {
            format!(
                "Oven: Baking {} Trays (All Rails, Convection Active)",
                assignments.len()
            )
        } else {
            "Oven: Baking Croissants (Convection Active)".to_owned()
        };
        phases.push(Builder::hold(
            PhaseTask::BakeCycle,
            bake_label,
            BAKE_DWELL_S,
            rx_oven,
            setup.q_stow,
            CLAMP_OPEN_M,
            DOOR_CLOSED_DEG,
            BAKE_FAN_RAD_S,
            BAKE_DAMPER_DEG,
            ControlMode::Stiff,
            false,
            assignments.last().unwrap().tray_index,
        ));
    }

    if matches!(mode, Mode::UnloadToRack | Mode::FullBakeCycle) {
        // Unload oven top-down (Rail #4 -> #3 -> #2 -> #1) so every extraction
        // has open headroom, and place onto rack bottom-up (Slot #5 -> #8).
        let unload_order: Vec<TrayAssignment> = assignments.iter().copied().rev().collect();
        let first_unload = unload_order[0].tray_index;

        let unload_init_door = if robot_arm_door {
            DOOR_CLOSED_DEG
        } else {
            DOOR_OPEN_DEG
        };
        phases.push(Builder::joint_move(
            PhaseTask::UnloadToRack,
            "Oven: Stop Fan, Open Door & Tilt Arm".into(),
            1.4,
            rx_oven,
            rx_oven,
            setup.q_stow,
            setup.q_drop,
            CLAMP_OPEN_M,
            unload_init_door,
            0.0,
            0.0,
            TransitKind::None,
            first_unload,
            None,
        ));
        phases.push(Builder::joint_move(
            PhaseTask::UnloadToRack,
            "Oven: Unfold Above Open Oven Mouth".into(),
            1.3,
            rx_oven,
            rx_oven,
            setup.q_drop,
            q_transit,
            CLAMP_OPEN_M,
            unload_init_door,
            0.0,
            0.0,
            TransitKind::None,
            first_unload,
            None,
        ));

        let mut q = q_transit;
        if robot_arm_door {
            let (open_phases, q_after_open) = b.actuate_oven_door(
                PhaseTask::UnloadToRack,
                "Open",
                rx_oven,
                q,
                rx_oven,
                q_transit,
                DOOR_CLOSED_DEG,
                DOOR_OPEN_DEG,
                first_unload,
            )?;
            phases.extend(open_phases);
            q = q_after_open;
        }
        let total_trays = unload_order.len();
        for (idx, a) in unload_order.iter().enumerate() {
            let is_last = idx + 1 == total_trays;
            let oven_prefix = if multi {
                format!(
                    "Oven Rail #{} [Unload {}/{}]",
                    a.oven_rail,
                    idx + 1,
                    total_trays
                )
            } else {
                "Oven".to_owned()
            };
            let rack_prefix = if multi {
                format!(
                    "Cooling Rack Slot #{} [{}/{}]",
                    a.rack_slot,
                    idx + 1,
                    total_trays
                )
            } else {
                "Cooling Rack".to_owned()
            };

            let (pick_oven, q_after_pick) = b.pick_at_station(
                PhaseTask::UnloadToRack,
                &oven_prefix,
                rx_oven,
                setup.oven_rail_pos(a.oven_rail),
                q,
                DOOR_OPEN_DEG,
                true,
                true,
                StationClearance::for_oven_rail(a.oven_rail),
                a.tray_index,
            )?;
            phases.extend(pick_oven);

            let door_after_pick = if is_last && !robot_arm_door {
                DOOR_CLOSED_DEG
            } else {
                DOOR_OPEN_DEG
            };
            let glide_dur = ((rx_rack - rx_oven).abs() / 0.38).max(2.6);
            let glide_label = if multi {
                format!(
                    "Overhead Rail: Oven Rail #{} -> Rack Slot #{}{}",
                    a.oven_rail,
                    a.rack_slot,
                    if is_last { " (Close Door)" } else { "" }
                )
            } else {
                "Overhead Rail: Oven -> Cooling Rack (Close Door)".to_owned()
            };
            phases.push(Builder::joint_move(
                PhaseTask::UnloadToRack,
                glide_label,
                glide_dur,
                rx_oven,
                rx_rack,
                q_after_pick,
                q_transit,
                CLAMP_CLOSE_M,
                door_after_pick,
                0.0,
                0.0,
                TransitKind::OvenToRack,
                a.tray_index,
                None,
            ));

            let (place_rack, q_after_place) = b.place_at_station(
                PhaseTask::UnloadToRack,
                &rack_prefix,
                rx_rack,
                setup.cooling_slot_pos(a.rack_slot),
                q_transit,
                door_after_pick,
                false,
                StationClearance::NOMINAL,
                a.tray_index,
            )?;
            phases.extend(place_rack);
            q = q_after_place;

            if let Some(next_a) = unload_order.get(idx + 1) {
                let return_dur = ((rx_rack - rx_oven).abs() / 0.55).max(1.8);
                phases.push(Builder::joint_move(
                    PhaseTask::UnloadToRack,
                    format!(
                        "Overhead Rail: Rack -> Oven Rail #{} (Unload {}/{})",
                        next_a.oven_rail,
                        idx + 2,
                        total_trays
                    ),
                    return_dur,
                    rx_rack,
                    rx_oven,
                    q,
                    q_transit,
                    CLAMP_OPEN_M,
                    DOOR_OPEN_DEG,
                    0.0,
                    0.0,
                    TransitKind::None,
                    next_a.tray_index,
                    None,
                ));
                q = q_transit;
            }
        }

        let last_tray = unload_order.last().unwrap().tray_index;
        if robot_arm_door {
            let (close_phases, q_after_close) = b.actuate_oven_door(
                PhaseTask::UnloadToRack,
                "Close",
                rx_rack,
                q,
                rx_rack,
                q_transit,
                DOOR_OPEN_DEG,
                DOOR_CLOSED_DEG,
                last_tray,
            )?;
            phases.extend(close_phases);
            q = q_after_close;
        }
        phases.push(Builder::joint_move(
            PhaseTask::UnloadToRack,
            "Rack: Fold Elbow Clear Below Rail".into(),
            1.2,
            rx_rack,
            rx_rack,
            q,
            setup.q_drop,
            CLAMP_OPEN_M,
            DOOR_CLOSED_DEG,
            0.0,
            0.0,
            TransitKind::None,
            last_tray,
            None,
        ));
        phases.push(Builder::joint_move(
            PhaseTask::UnloadToRack,
            "Rack: Stow Flat Under Ceiling Rail".into(),
            0.7,
            rx_rack,
            rx_rack,
            setup.q_drop,
            setup.q_stow,
            CLAMP_OPEN_M,
            DOOR_CLOSED_DEG,
            0.0,
            0.0,
            TransitKind::None,
            last_tray,
            None,
        ));
    }

    if phases.is_empty() {
        bail!("Empty gantry plan");
    }
    let total_s: f64 = phases.iter().map(|p| p.duration_s).sum();
    let first = &phases[0];
    let first_transit_tray = phases
        .iter()
        .find(|p| p.transit != TransitKind::None)
        .map_or(assignments[0].tray_index, |p| p.active_tray);

    let mut start_tray_positions = setup.tray_park_positions;
    match mode {
        Mode::UnloadToRack => {
            for a in &assignments {
                start_tray_positions[a.tray_index] = setup.oven_rail_pos(a.oven_rail);
            }
        }
        Mode::LoadOven | Mode::FullBakeCycle => {
            start_tray_positions[assignments[0].tray_index] = setup.prep_tray_pos;
        }
    }

    // For blocked-rack checks, block the first cooling rack target slot of this shift.
    let first_rack_slot = assignments.last().unwrap().rack_slot;
    let first_rack_pos = setup.cooling_slot_pos(first_rack_slot);
    let obstacle_target_pos = [
        first_rack_pos[0],
        first_rack_pos[1],
        first_rack_pos[2] + 0.055,
    ];

    Ok(Plan {
        start_rail_x: first.rail_x0,
        start_q: first.q_waypoints[0],
        start_clamp_m: first.clamp_m0,
        start_door_deg: first.door_deg,
        start_tray_positions,
        obstacle_target_pos,
        assignments,
        first_transit_tray,
        total_s,
        phases,
    })
}

pub struct PlanSample<'a> {
    pub control: GantryControl,
    /// The index of the phase in `Plan::phases`; after the plan, the last.
    pub phase: usize,
    pub task: PhaseTask,
    pub label: &'a str,
    pub control_mode: ControlMode,
    pub require_door_open: bool,
    pub transit: TransitKind,
    pub phase_elapsed_s: f64,
    pub active_tray: usize,
    pub stage_prep_tray: Option<usize>,
}

pub fn sample_plan<'a>(plan: &'a Plan, elapsed_s: f64, fault: Fault) -> PlanSample<'a> {
    let mut acc = 0.0;
    for (phase, ph) in plan.phases.iter().enumerate() {
        if elapsed_s < acc + ph.duration_s {
            let dur = ph.duration_s.max(1e-6);
            let local_t = elapsed_s - acc;
            let (s, ds) = quintic(local_t / dur);
            let rail_x = ph.rail_x0 + (ph.rail_x1 - ph.rail_x0) * s;
            let rail_v = (ph.rail_x1 - ph.rail_x0) * (ds / dur);

            let n_seg = ph.q_waypoints.len().saturating_sub(1);
            let (q_target, qd_target) = if n_seg == 0 {
                (ph.q_waypoints[0], [0.0; 6])
            } else {
                let sf = s * n_seg as f64;
                let seg_i = (sf.floor() as usize).min(n_seg - 1);
                let lf = sf - seg_i as f64;
                let q0 = ph.q_waypoints[seg_i];
                let q1 = ph.q_waypoints[seg_i + 1];
                let mut q = [0.0; 6];
                let mut qd = [0.0; 6];
                let rate = (n_seg as f64) * ds / dur;
                for i in 0..6 {
                    q[i] = q0[i] + (q1[i] - q0[i]) * lf;
                    qd[i] = (q1[i] - q0[i]) * rate;
                }
                (q, qd)
            };

            let planned_clamp_m = ph.clamp_m0 + (ph.clamp_m1 - ph.clamp_m0) * s;
            let mut clamp_m = planned_clamp_m;
            let mut door_deg = ph.door_deg0 + (ph.door_deg - ph.door_deg0) * s;
            let mut q_cmd = q_target;
            if fault == Fault::ClosedDoor {
                door_deg = 0.0;
            }
            if fault == Fault::LostGrip
                && ph.transit != TransitKind::None
                && ph.active_tray == plan.first_transit_tray
                && local_t >= 0.7
            {
                clamp_m = CLAMP_OPEN_M;
                q_cmd[5] += 0.65;
            }

            let compliant = ph.control_mode == ControlMode::Compliant;
            let prev_door = phase
                .checked_sub(1)
                .map_or(ph.door_deg0, |idx| plan.phases[idx].door_deg);
            let door_delta = (ph.door_deg - ph.door_deg0)
                .abs()
                .max((ph.door_deg - prev_door).abs());
            let handle_rad = if door_delta > 10.0 && fault != Fault::ClosedDoor {
                0.42 * (std::f64::consts::PI * (local_t / dur).clamp(0.0, 1.0)).sin()
            } else {
                0.0
            };

            return PlanSample {
                control: GantryControl {
                    rail_x,
                    rail_v,
                    q_target: q_cmd,
                    qd_target,
                    clamp_m,
                    door_rad: door_deg.to_radians(),
                    handle_rad,
                    fan_rad_s: ph.fan_rad_s,
                    damper_rad: ph.damper_deg.to_radians(),
                    carrying: planned_clamp_m < 0.0 && clamp_m < 0.0,
                    compliant,
                },
                phase,
                task: ph.task,
                label: &ph.label,
                control_mode: ph.control_mode,
                require_door_open: ph.require_door_open,
                transit: ph.transit,
                phase_elapsed_s: local_t,
                active_tray: ph.active_tray,
                stage_prep_tray: ph.stage_prep_tray,
            };
        }
        acc += ph.duration_s;
    }

    let last = plan.phases.last().unwrap();
    let q_end = *last.q_waypoints.last().unwrap();
    PlanSample {
        control: GantryControl {
            rail_x: last.rail_x1,
            rail_v: 0.0,
            q_target: q_end,
            qd_target: [0.0; 6],
            clamp_m: last.clamp_m1,
            door_rad: if fault == Fault::ClosedDoor {
                0.0
            } else {
                last.door_deg.to_radians()
            },
            handle_rad: 0.0,
            fan_rad_s: last.fan_rad_s,
            damper_rad: last.damper_deg.to_radians(),
            carrying: false,
            compliant: false,
        },
        phase: plan.phases.len() - 1,
        task: last.task,
        label: &last.label,
        control_mode: ControlMode::Stiff,
        require_door_open: false,
        transit: TransitKind::None,
        phase_elapsed_s: 0.0,
        active_tray: last.active_tray,
        stage_prep_tray: None,
    }
}

fn verify_settled_tray(
    station: String,
    tray_index: usize,
    target_pos: [f64; 3],
    m: &GantryMeasurement,
    oven_touch_n: f64,
    rack_contacts: usize,
    contact_ok: bool,
) -> StationReceipt {
    let pose = m.trays[tray_index];
    let dx = pose[0] - target_pos[0];
    let dy = pose[1] - target_pos[1];
    let dz = pose[2] - target_pos[2];
    let pos_err_mm = (dx * dx + dy * dy + dz * dz).sqrt() * 1000.0;
    let tilt = m.tray_tilts_deg[tray_index];
    let speed = m.tray_speeds_m_s[tray_index];
    let released = m.gripper_tray_contacts[tray_index] == 0;
    let passed = pos_err_mm <= 22.0
        && (dz.abs() * 1000.0) <= 8.0
        && tilt <= 3.5
        && speed <= 0.02
        && released
        && contact_ok;
    StationReceipt {
        station,
        tray_index,
        pos_err_mm,
        max_tilt_deg: tilt,
        speed_m_s: speed,
        oven_rail2_touch_n: oven_touch_n,
        rack_slot7_contacts: rack_contacts,
        gripper_released: released,
        passed,
    }
}

pub fn verify_oven_rail(
    assignment: TrayAssignment,
    target_pos: [f64; 3],
    m: &GantryMeasurement,
) -> StationReceipt {
    let rail_idx = assignment.oven_rail.saturating_sub(1) as usize;
    let touch_n = m.oven_rail_touch_n[rail_idx];
    let ledge_contacts = m.tray_oven_contacts[assignment.tray_index][rail_idx];
    verify_settled_tray(
        format!("oven_rail{}", assignment.oven_rail),
        assignment.tray_index,
        target_pos,
        m,
        touch_n,
        0,
        ledge_contacts >= 2 && touch_n >= 3.0,
    )
}

pub fn verify_rack_slot(
    assignment: TrayAssignment,
    target_pos: [f64; 3],
    m: &GantryMeasurement,
) -> StationReceipt {
    let slot_idx = rack_slot_index(assignment.rack_slot);
    let contacts = m.tray_rack_contacts[assignment.tray_index][slot_idx];
    verify_settled_tray(
        format!("cooling_rack_slot{}", assignment.rack_slot),
        assignment.tray_index,
        target_pos,
        m,
        0.0,
        contacts,
        contacts >= 2,
    )
}
