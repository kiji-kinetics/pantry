//! Data-driven appliance descriptors loaded from verified
//! `assets/bakery-mujoco/appliances.json` (Plan 107 Track B Phase 3).
//!
//! Replaces closed `appliances::Name`, `appliances::Grinder`, and
//! `appliance_espresso::Model` enums and all per-appliance match arms.
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, path::Path};

use crate::{
    appliance_espresso::{Group, Outlet},
    artifact::read_json,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ApplianceFamily {
    Espresso,
    Hob,
    Refrigerator,
    Oven,
    Motor,
    Milk,
    Scale,
    Dishwasher,
    IceMaker,
    Pastry,
    Fixture,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PortDescriptor {
    pub body: String,
    pub radius: f64,
    pub bottom: f64,
    pub maximum_l: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DoorControlDescriptor {
    pub actuator: String,
    pub open_target: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LidControlDescriptor {
    pub actuator: String,
    pub open_target: f64,
    #[serde(default)]
    pub secondary_actuator: Option<String>,
    #[serde(default)]
    pub secondary_open_target: Option<f64>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum HandlingGateDescriptor {
    JointMax {
        joint: String,
        limit: f64,
        message: String,
    },
    JointMin {
        joint: String,
        limit: f64,
        message: String,
    },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NamedActuatorTarget {
    pub name: String,
    pub open_target: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PressureActuatorDescriptor {
    pub name: String,
    pub max_bar: f64,
    pub scale: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DripTrayActuatorDescriptor {
    pub name: String,
    pub extended_m: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FreePortafilterDescriptor {
    pub body: String,
    pub seat_site: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EspressoDescriptor {
    pub wire_alias: String,
    pub prefix: String,
    pub groups: Vec<Group>,
    pub outlets: Vec<Outlet>,
    pub maximum_w: f64,
    pub cup_radius_m: f64,
    pub coffee_capacity_j_k: f64,
    pub steam_capacity_j_k: f64,
    pub has_power_actuator: bool,
    pub has_dose_actuators: bool,
    pub has_guided_cups: bool,
    pub has_live_timers: bool,
    #[serde(default)]
    pub free_portafilter: Option<FreePortafilterDescriptor>,
    #[serde(default)]
    pub hot_water_actuator: Option<String>,
    pub steam_actuators: BTreeMap<String, String>,
    pub wand_actuators: BTreeMap<String, String>,
    pub wand_range_deg: [f64; 2],
    pub steam_travel: f64,
    pub power_travel: f64,
    pub water_travel: f64,
    #[serde(default)]
    pub coffee_pressure_actuator: Option<PressureActuatorDescriptor>,
    #[serde(default)]
    pub steam_pressure_actuator: Option<PressureActuatorDescriptor>,
    #[serde(default)]
    pub drip_tray_actuator: Option<DripTrayActuatorDescriptor>,
}

impl EspressoDescriptor {
    pub fn part(&self, suffix: &str) -> String {
        format!("{}_{suffix}", self.prefix)
    }

    pub fn require_group(&self, group: Group) -> Result<()> {
        ensure!(
            self.groups.contains(&group),
            "This espresso machine has one brew group"
        );
        Ok(())
    }

    pub fn require_outlet(&self, outlet: Outlet) -> Result<()> {
        ensure!(
            self.outlets.contains(&outlet),
            "This espresso machine has one brew group"
        );
        Ok(())
    }

    pub fn steam_actuator(&self, group: Group) -> Result<&str> {
        self.steam_actuators
            .get(group.label())
            .map(String::as_str)
            .with_context(|| format!("Missing steam actuator for group {}", group.label()))
    }

    pub fn wand_actuator(&self, group: Group) -> Result<&str> {
        self.wand_actuators
            .get(group.label())
            .map(String::as_str)
            .with_context(|| format!("Missing wand actuator for group {}", group.label()))
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum HobAbsentPolicy {
    Fault,
    OffAfter { seconds: f64 },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HobDescriptor {
    pub rated_w: f64,
    pub efficiency: f64,
    pub pan_capacity_j_k: f64,
    pub plate_capacity_j_k: f64,
    pub max_pan_c: f64,
    pub max_content_c: f64,
    pub supports_temperature_mode: bool,
    pub absent_policy: HobAbsentPolicy,
    pub plate_geom: String,
    pub pan_base_geom: String,
    pub pan_bottom_site: String,
    pub zone_site: String,
    pub pan_body: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OvenDescriptor {
    pub heater_w: f64,
    pub chamber_capacity_j_k: f64,
    pub tray_capacity_j_k: f64,
    pub loss_closed_w_k: f64,
    pub loss_open_w_k: f64,
    pub transfer_w_k: f64,
    pub tray_loss_w_k: f64,
    pub load_conductance_w_k: f64,
    pub door_hinge: String,
    pub door_closed_threshold_rad: f64,
    pub handling_open_rad: f64,
    pub door_demo_actuator: String,
    pub door_demo_open_rad: f64,
    #[serde(default)]
    pub handle_actuator: Option<NamedActuatorTarget>,
    pub tray_body: String,
    pub tray_center: [f64; 3],
    pub tray_half: [f64; 3],
    pub chamber_low: [f64; 3],
    pub chamber_high: [f64; 3],
    pub slots: Vec<String>,
    pub slot_half: [f64; 3],
    pub temp_range_c: [f64; 2],
    pub bake_duration_range_s: [f64; 2],
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FixtureControlGains {
    pub gain: f64,
    pub pos_gain: f64,
    pub vel_gain: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RefrigeratorDoorDescriptor {
    pub joint: String,
    pub actuator: String,
    pub open_target_rad: f64,
    pub handling_open_rad: f64,
    pub aperture_divisor: f64,
    #[serde(default)]
    pub contact_geom: Option<String>,
    #[serde(default)]
    pub fixture_control: Option<FixtureControlGains>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RefrigeratorSlotDescriptor {
    pub right: bool,
    pub level: u8,
    pub site: String,
    pub door_index: usize,
    pub half: [f64; 3],
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RefrigeratorDescriptor {
    pub electric_w: f64,
    pub cop: f64,
    pub cabinet_capacity_j_k: f64,
    pub container_capacity_j_k: f64,
    pub loss_closed_w_k: f64,
    pub loss_open_w_k: f64,
    pub transfer_w_k: f64,
    pub container_air_w_k: f64,
    pub load_conductance_w_k: f64,
    pub setpoint_low_c: f64,
    pub setpoint_high_c: f64,
    pub container_body: String,
    pub container_center: [f64; 3],
    pub container_half: [f64; 3],
    pub inside_low: [f64; 3],
    pub inside_high: [f64; 3],
    #[serde(default)]
    pub container_contact_geom: Option<String>,
    pub doors: Vec<RefrigeratorDoorDescriptor>,
    pub storage_slots: Vec<RefrigeratorSlotDescriptor>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IceMakerDescriptor {
    pub door_hinge: String,
    pub door_actuator: String,
    pub door_open_rad: f64,
    pub handling_open_rad: f64,
    #[serde(default)]
    pub power_switch_actuator: Option<String>,
    #[serde(default)]
    pub power_switch_on: f64,
    #[serde(default)]
    pub water_plate_actuator: Option<String>,
    pub scoop_body: String,
    pub scoop_center: [f64; 3],
    pub scoop_half: [f64; 3],
    pub bin_low: [f64; 3],
    pub bin_high: [f64; 3],
    pub electric_freeze_w: f64,
    pub electric_harvest_w: f64,
    pub electric_hold_w: f64,
    pub cooling_w: f64,
    pub bin_max_kg: f64,
    pub initial_ice_kg: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PowerButtonDescriptor {
    pub actuator: String,
    pub pressed: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DialScaleActuator {
    pub name: String,
    pub divisor: f64,
    pub clamp_range: [f64; 2],
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrinderDescriptor {
    pub aliases: Vec<String>,
    pub espresso_dial_rad: f64,
    pub pour_over_dial_rad: f64,
    pub dial_actuator: String,
    #[serde(default)]
    pub dial_scale_actuator: Option<DialScaleActuator>,
    pub dial_range_rad: [f64; 2],
    #[serde(default)]
    pub purge_actuator: Option<String>,
    #[serde(default)]
    pub purge_target: Option<f64>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlanetaryAttachmentsDescriptor {
    pub prefix: String,
    pub bowl_body: String,
    pub beater_body: String,
    pub whip_body: String,
    pub guard_actuator: String,
    pub guard_joint: String,
    pub guard_open_rad: f64,
    pub lift_actuator: String,
    pub lift_joint: String,
    pub lift_down_m: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GuardControlDescriptor {
    pub actuator: String,
    pub open_target: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LiftControlDescriptor {
    pub actuator: String,
    pub lowered_target: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum MotorModeDescriptor {
    Planetary {
        speeds_rpm: Vec<f64>,
        max_duration_s: f64,
    },
    Blend {
        min_percent: u8,
        max_percent: u8,
        rpm_per_percent: f64,
        max_duration_s: f64,
    },
    Grind {
        rpm: f64,
        max_duration_s: f64,
    },
    Milk {
        rpm: f64,
        cold_max_duration_s: f64,
        heated_max_duration_s: f64,
        target_c_range: [f64; 2],
        heater_w: f64,
        efficiency: f64,
        jug_loss_w_k: f64,
        jug_capacity_j_k: f64,
        exchange_conductance_w_k: f64,
    },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum PlacementGateDescriptor {
    VesselSeated {
        reason: String,
    },
    Coupling {
        name: String,
        reason: String,
    },
    XorCoupling {
        first: String,
        second: String,
        reason: String,
    },
    JointAbsMax {
        joint: String,
        limit: f64,
        reason: String,
    },
    JointMax {
        joint: String,
        limit: f64,
        reason: String,
    },
    JointMin {
        joint: String,
        limit: f64,
        reason: String,
    },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MotorDescriptor {
    pub drive_actuator: String,
    pub shaft_joint: String,
    #[serde(default)]
    pub orbit_joint: Option<String>,
    #[serde(default)]
    pub orbit_actuator: Option<String>,
    pub gain: f64,
    pub ramp_rpm_s: f64,
    pub drag: f64,
    pub divisor: f64,
    pub brake_on_disable: bool,
    pub pause_on_stop_or_gate: bool,
    pub stall_grace_s: f64,
    pub stall_ratio: f64,
    pub stall_debounce_s: f64,
    #[serde(default)]
    pub volume_bounds_l: Option<[f64; 2]>,
    #[serde(default)]
    pub power_button: Option<PowerButtonDescriptor>,
    #[serde(default)]
    pub grinder: Option<GrinderDescriptor>,
    #[serde(default)]
    pub planetary_attachments: Option<PlanetaryAttachmentsDescriptor>,
    #[serde(default)]
    pub guard_control: Option<GuardControlDescriptor>,
    #[serde(default)]
    pub lift_control: Option<LiftControlDescriptor>,
    pub mode: MotorModeDescriptor,
    pub gates: Vec<PlacementGateDescriptor>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FixtureActuatorDescriptor {
    pub name: String,
    #[serde(default)]
    pub joint: Option<String>,
    pub min: f64,
    pub max: f64,
    pub role: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FixtureDescriptor {
    pub standby_w: f64,
    pub actuators: Vec<FixtureActuatorDescriptor>,
}

/// Complete physical and control descriptor of one appliance.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApplianceDescriptor {
    pub name: String,
    pub family: ApplianceFamily,
    pub timestep: f64,
    pub assets: Vec<String>,
    pub has_payload: bool,
    #[serde(default)]
    pub has_socket_vessel: bool,
    #[serde(default)]
    pub seat_site: Option<String>,
    #[serde(default)]
    pub foot_geom: Option<String>,
    #[serde(default)]
    pub port: Option<PortDescriptor>,
    #[serde(default)]
    pub ambient_cooling: bool,
    #[serde(default = "default_display_color")]
    pub display_color: [f64; 3],
    #[serde(default)]
    pub live_displays: Vec<String>,
    #[serde(default)]
    pub live_lamps: Vec<String>,
    #[serde(default)]
    pub door: Option<DoorControlDescriptor>,
    #[serde(default)]
    pub lid: Option<LidControlDescriptor>,
    #[serde(default)]
    pub handling_gate: Option<HandlingGateDescriptor>,
    #[serde(default)]
    pub espresso: Option<EspressoDescriptor>,
    #[serde(default)]
    pub hob: Option<HobDescriptor>,
    #[serde(default)]
    pub oven: Option<OvenDescriptor>,
    #[serde(default)]
    pub refrigerator: Option<RefrigeratorDescriptor>,
    #[serde(default)]
    pub ice_maker: Option<IceMakerDescriptor>,
    #[serde(default)]
    pub motor: Option<MotorDescriptor>,
    #[serde(default)]
    pub fixture: Option<FixtureDescriptor>,
}

fn default_display_color() -> [f64; 3] {
    [0.15, 0.75, 0.8]
}

impl ApplianceDescriptor {
    pub fn seat_site(&self) -> &str {
        self.seat_site.as_deref().unwrap_or("vessel_socket")
    }

    pub fn require_port(&self) -> Result<&PortDescriptor> {
        self.port
            .as_ref()
            .with_context(|| format!("Appliance {} has no carrier vessel port", self.name))
    }

    pub fn require_espresso(&self) -> Result<&EspressoDescriptor> {
        self.espresso
            .as_ref()
            .with_context(|| format!("Appliance {} has no espresso descriptor", self.name))
    }

    pub fn require_hob(&self) -> Result<&HobDescriptor> {
        self.hob
            .as_ref()
            .with_context(|| format!("Appliance {} has no hob descriptor", self.name))
    }

    pub fn require_oven(&self) -> Result<&OvenDescriptor> {
        self.oven
            .as_ref()
            .with_context(|| format!("Appliance {} has no oven descriptor", self.name))
    }

    pub fn require_refrigerator(&self) -> Result<&RefrigeratorDescriptor> {
        self.refrigerator
            .as_ref()
            .with_context(|| format!("Appliance {} has no refrigerator descriptor", self.name))
    }

    pub fn require_ice_maker(&self) -> Result<&IceMakerDescriptor> {
        self.ice_maker
            .as_ref()
            .with_context(|| format!("Appliance {} has no ice-maker descriptor", self.name))
    }

    pub fn require_motor(&self) -> Result<&MotorDescriptor> {
        self.motor
            .as_ref()
            .with_context(|| format!("Appliance {} has no motor descriptor", self.name))
    }

    pub fn require_fixture(&self) -> Result<&FixtureDescriptor> {
        self.fixture
            .as_ref()
            .with_context(|| format!("Appliance {} has no fixture descriptor", self.name))
    }

    fn validate(&self) -> Result<()> {
        ensure!(
            !self.name.is_empty()
                && self.name.len() <= 64
                && self
                    .name
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'),
            "Invalid appliance name: {}",
            self.name
        );
        ensure!(
            self.timestep.is_finite() && self.timestep > 0. && self.timestep <= 0.02,
            "Invalid timestep on {}",
            self.name
        );
        ensure!(
            self.assets.iter().any(|file| file == "native.xml"),
            "Appliance {} must list native.xml",
            self.name
        );
        if let Some(port) = &self.port {
            ensure!(
                port.radius.is_finite()
                    && port.radius > 0.
                    && port.radius <= 1.
                    && port.bottom.is_finite()
                    && port.maximum_l.is_finite()
                    && port.maximum_l > 0.
                    && port.maximum_l <= 500.,
                "Invalid port bounds on {}",
                self.name
            );
        }
        match self.family {
            ApplianceFamily::Espresso => {
                let e = self.require_espresso()?;
                ensure!(
                    e.maximum_w.is_finite()
                        && (100. ..=20_000.).contains(&e.maximum_w)
                        && e.coffee_capacity_j_k.is_finite()
                        && (100. ..=500_000.).contains(&e.coffee_capacity_j_k)
                        && e.steam_capacity_j_k.is_finite()
                        && (100. ..=500_000.).contains(&e.steam_capacity_j_k)
                        && !e.groups.is_empty()
                        && e.wand_range_deg[0] <= e.wand_range_deg[1],
                    "Invalid espresso descriptor bounds on {}",
                    self.name
                );
            }
            ApplianceFamily::Hob => {
                let h = self.require_hob()?;
                ensure!(
                    h.rated_w.is_finite()
                        && (100. ..=20_000.).contains(&h.rated_w)
                        && (0.1..=1.).contains(&h.efficiency)
                        && (50. ..=400.).contains(&h.max_pan_c)
                        && (50. ..=200.).contains(&h.max_content_c)
                        && h.pan_capacity_j_k > 0.
                        && h.plate_capacity_j_k > 0.,
                    "Invalid hob descriptor bounds on {}",
                    self.name
                );
            }
            ApplianceFamily::Oven => {
                let o = self.require_oven()?;
                ensure!(
                    o.heater_w.is_finite()
                        && (100. ..=50_000.).contains(&o.heater_w)
                        && o.chamber_capacity_j_k > 0.
                        && o.tray_capacity_j_k > 0.
                        && o.temp_range_c[0] >= 0.
                        && o.temp_range_c[1] <= 400.
                        && o.temp_range_c[0] < o.temp_range_c[1]
                        && o.bake_duration_range_s[0] > 0.
                        && o.bake_duration_range_s[0] < o.bake_duration_range_s[1]
                        && !o.slots.is_empty(),
                    "Invalid oven descriptor bounds on {}",
                    self.name
                );
            }
            ApplianceFamily::Refrigerator => {
                let r = self.require_refrigerator()?;
                ensure!(
                    r.electric_w.is_finite()
                        && (10. ..=10_000.).contains(&r.electric_w)
                        && (0.1..=10.).contains(&r.cop)
                        && r.cabinet_capacity_j_k > 0.
                        && r.container_capacity_j_k > 0.
                        && r.setpoint_low_c >= -40.
                        && r.setpoint_high_c <= 25.
                        && r.setpoint_low_c < r.setpoint_high_c
                        && !r.doors.is_empty()
                        && r.doors.len() <= 2,
                    "Invalid refrigerator descriptor bounds on {}",
                    self.name
                );
            }
            ApplianceFamily::IceMaker => {
                let im = self.require_ice_maker()?;
                ensure!(
                    im.cooling_w.is_finite()
                        && (10. ..=5_000.).contains(&im.cooling_w)
                        && im.bin_max_kg > 0.
                        && im.bin_max_kg <= 500.
                        && im.initial_ice_kg >= 0.
                        && im.initial_ice_kg <= im.bin_max_kg,
                    "Invalid ice-maker descriptor bounds on {}",
                    self.name
                );
            }
            ApplianceFamily::Motor | ApplianceFamily::Milk => {
                let m = self.require_motor()?;
                ensure!(
                    m.gain.is_finite()
                        && m.gain > 0.
                        && m.ramp_rpm_s.is_finite()
                        && m.ramp_rpm_s > 0.
                        && m.divisor.is_finite()
                        && m.divisor > 0.
                        && m.stall_grace_s >= 0.
                        && (0. ..=1.).contains(&m.stall_ratio)
                        && m.stall_debounce_s > 0.,
                    "Invalid motor descriptor bounds on {}",
                    self.name
                );
            }
            ApplianceFamily::Fixture => {
                let f = self.require_fixture()?;
                ensure!(
                    f.standby_w.is_finite() && (0. ..=10_000.).contains(&f.standby_w),
                    "Invalid fixture standby power on {}",
                    self.name
                );
                for actuator in &f.actuators {
                    ensure!(
                        actuator.min.is_finite()
                            && actuator.max.is_finite()
                            && actuator.min <= actuator.max,
                        "Invalid fixture actuator bounds on {}:{}",
                        self.name,
                        actuator.name
                    );
                }
            }
            ApplianceFamily::Scale | ApplianceFamily::Dishwasher | ApplianceFamily::Pastry => {}
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApplianceTableFile {
    schema_version: u32,
    appliances: Vec<ApplianceDescriptor>,
}

/// Verified runtime registry of all engine appliances.
#[derive(Clone, Debug)]
pub struct ApplianceRegistry {
    by_name: BTreeMap<String, ApplianceDescriptor>,
    grinder_aliases: BTreeMap<String, String>,
    espresso_aliases: BTreeMap<String, String>,
}

impl ApplianceRegistry {
    pub fn load(root: &Path, manifest_files: &BTreeMap<String, String>) -> Result<Self> {
        let table_path = "assets/bakery-mujoco/appliances.json";
        ensure!(
            manifest_files.contains_key(table_path),
            "Asset manifest does not sign {table_path}"
        );
        let table: ApplianceTableFile = read_json(&root.join(table_path))?;
        ensure!(
            table.schema_version == 2,
            "Unsupported appliances.json schemaVersion: {}",
            table.schema_version
        );
        ensure!(
            !table.appliances.is_empty(),
            "{table_path} must declare at least one appliance"
        );
        let mut by_name = BTreeMap::new();
        let mut grinder_aliases = BTreeMap::new();
        let mut espresso_aliases = BTreeMap::new();
        for descriptor in table.appliances {
            descriptor.validate()?;
            ensure!(
                !by_name.contains_key(&descriptor.name),
                "Duplicate appliance in {table_path}: {}",
                descriptor.name
            );
            if let Some(grinder) = descriptor.motor.as_ref().and_then(|m| m.grinder.as_ref()) {
                grinder_aliases.insert(descriptor.name.clone(), descriptor.name.clone());
                for alias in &grinder.aliases {
                    grinder_aliases.insert(alias.clone(), descriptor.name.clone());
                }
            }
            if let Some(espresso) = &descriptor.espresso {
                espresso_aliases.insert(descriptor.name.clone(), descriptor.name.clone());
                espresso_aliases.insert(espresso.wire_alias.clone(), descriptor.name.clone());
            }
            by_name.insert(descriptor.name.clone(), descriptor);
        }
        Ok(Self {
            by_name,
            grinder_aliases,
            espresso_aliases,
        })
    }

    pub fn get(&self, name: &str) -> Result<&ApplianceDescriptor> {
        self.by_name
            .get(name)
            .with_context(|| format!("Unknown appliance: {name}"))
    }

    pub fn resolve_grinder(&self, raw: &str) -> Result<(&ApplianceDescriptor, &GrinderDescriptor)> {
        let Some(canonical) = self.grinder_aliases.get(raw) else {
            bail!("Unknown burr grinder: {raw}");
        };
        let descriptor = self.get(canonical)?;
        let grinder = descriptor
            .motor
            .as_ref()
            .and_then(|m| m.grinder.as_ref())
            .context("Appliance has no grinder descriptor")?;
        Ok((descriptor, grinder))
    }

    pub fn resolve_espresso(
        &self,
        raw: &str,
    ) -> Result<(&ApplianceDescriptor, &EspressoDescriptor)> {
        let Some(canonical) = self.espresso_aliases.get(raw) else {
            bail!("Unknown espresso machine: {raw}");
        };
        let descriptor = self.get(canonical)?;
        let espresso = descriptor.require_espresso()?;
        Ok((descriptor, espresso))
    }
}
