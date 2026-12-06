//! Shared espresso-machine control rehearsal driven purely by verified
//! `EspressoDescriptor` entries in `assets/bakery-mujoco/appliances.json`.
//! Thermal losses, flow and component inertia are assumptions; this is not
//! espresso extraction or pressure-vessel qualification.
use crate::{
    appliance_descriptors::EspressoDescriptor,
    appliances::{Contents, Hand, Name, Program, apply_pose_wrench, norm3, range, sub3},
    native::ApplianceEngine,
};
use anyhow::{Result, bail, ensure};
use serde::{Deserialize, Deserializer, Serialize};
use std::{fmt, str::FromStr};

/// Validated kebab-case espresso machine wire alias or canonical appliance slug
/// (e.g. `"linea"`, `"eagle-one"`, `"e1-prima"`, `"wpm-kd-330x"`).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(transparent)]
pub struct Model(String);

impl Model {
    pub fn parse(raw: &str) -> Result<Self> {
        Name::parse(raw).map(|name| Self(name.as_str().to_owned()))
    }

    pub fn from_descriptor(descriptor: &EspressoDescriptor) -> Self {
        Self(descriptor.wire_alias.clone())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for Model {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

impl FromStr for Model {
    type Err = anyhow::Error;

    fn from_str(raw: &str) -> Result<Self> {
        Self::parse(raw)
    }
}

impl<'de> Deserialize<'de> for Model {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Self::parse(&raw).map_err(serde::de::Error::custom)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Group {
    Left,
    Right,
}
impl Group {
    pub fn index(self) -> usize {
        match self {
            Self::Left => 0,
            Self::Right => 1,
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            Self::Left => "left",
            Self::Right => "right",
        }
    }
    pub fn outlet(self) -> Outlet {
        match self {
            Self::Left => Outlet::Left,
            Self::Right => Outlet::Right,
        }
    }
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PortafilterPosition {
    Unlocked,
    Removed,
    Seated,
    Locked,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GuidedFilter {
    pub target: PortafilterPosition,
    pub lift_setpoint_m: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Power {
    Off,
    On { coffee_c: f64, steam_c: f64 },
    NoWater,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Dispense {
    Idle,
    Dispensing {
        elapsed_s: f64,
        duration_s: f64,
        delivered_g: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        flow_rate_g_s: Option<f64>,
    },
    Complete {
        elapsed_s: f64,
        delivered_g: f64,
    },
    Interrupted {
        elapsed_s: f64,
        delivered_g: f64,
    },
}
impl Dispense {
    pub fn active(&self) -> bool {
        matches!(self, Self::Dispensing { .. })
    }
    pub fn elapsed(&self) -> f64 {
        match self {
            Self::Idle => 0.,
            Self::Dispensing { elapsed_s, .. }
            | Self::Complete { elapsed_s, .. }
            | Self::Interrupted { elapsed_s, .. } => *elapsed_s,
        }
    }
    fn step(&mut self, dt: f64, default_flow_g_s: f64) -> f64 {
        let Self::Dispensing {
            elapsed_s,
            duration_s,
            delivered_g,
            flow_rate_g_s,
        } = self
        else {
            return 0.;
        };
        let flow_g_s = flow_rate_g_s.unwrap_or(default_flow_g_s);
        let active_dt = dt.min((*duration_s - *elapsed_s).max(0.));
        let delivered = active_dt * flow_g_s;
        *elapsed_s += active_dt;
        *delivered_g += delivered;
        if *elapsed_s >= *duration_s - 1e-9 {
            *self = Self::Complete {
                elapsed_s: *duration_s,
                delivered_g: *delivered_g,
            };
        }
        delivered
    }
    fn validate(&self, maximum_g: f64) -> Result<()> {
        match *self {
            Self::Idle => {}
            Self::Dispensing {
                elapsed_s,
                duration_s,
                delivered_g,
                flow_rate_g_s,
            } => {
                range(duration_s, 1., 60.)?;
                range(elapsed_s, 0., duration_s)?;
                if let Some(rate) = flow_rate_g_s {
                    range(rate, 0.5, 5.0)?;
                }
                let bound = maximum_g.max(60. * flow_rate_g_s.unwrap_or(2.0));
                range(delivered_g, 0., bound)?;
            }
            Self::Complete {
                elapsed_s,
                delivered_g,
            }
            | Self::Interrupted {
                elapsed_s,
                delivered_g,
            } => {
                range(elapsed_s, 0., 60.)?;
                range(delivered_g, 0., maximum_g.max(300.))?;
            }
        }
        Ok(())
    }
    fn interrupt(&mut self) {
        if let Self::Dispensing {
            elapsed_s,
            delivered_g,
            ..
        } = *self
        {
            *self = Self::Interrupted {
                elapsed_s,
                delivered_g,
            };
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Outlet {
    Left,
    Right,
    HotWater,
}
impl Outlet {
    pub fn index(self) -> usize {
        match self {
            Self::Left => 0,
            Self::Right => 1,
            Self::HotWater => 2,
        }
    }
    fn label(self) -> &'static str {
        match self {
            Self::Left => "left",
            Self::Right => "right",
            Self::HotWater => "hot_water",
        }
    }
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CupPosition {
    Placed,
    Removed,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DoseSlot {
    One,
    Two,
}
impl DoseSlot {
    pub fn index(self) -> usize {
        match self {
            Self::One => 0,
            Self::Two => 1,
        }
    }
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DoseControl {
    One,
    Two,
    Manual,
}
impl DoseControl {
    fn index(self) -> usize {
        match self {
            Self::One => 1,
            Self::Two => 2,
            Self::Manual => 3,
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Cup {
    pub position: CupPosition,
    pub mass_g: f64,
    pub temperature_c: f64,
    pub travel_m: f64,
    pub travel_setpoint_m: f64,
    pub support_n: f64,
}
impl Cup {
    fn collect(&mut self, delivered_g: f64, inlet_c: f64, dt: f64) -> f64 {
        let collected = if matches!(self.position, CupPosition::Placed) && self.travel_m < 0.001 {
            delivered_g.min((250. - self.mass_g).max(0.))
        } else {
            0.
        };
        // Water and a 200 g ceramic cup share one temperature. No extraction chemistry.
        let capacity = 150. + self.mass_g * 4.18;
        self.temperature_c = (capacity * self.temperature_c + collected * 4.18 * inlet_c)
            / (capacity + collected * 4.18);
        self.mass_g += collected;
        self.temperature_c +=
            (20. - self.temperature_c) * (1. - (-0.8 * dt / (150. + self.mass_g * 4.18)).exp());
        delivered_g - collected
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Espresso {
    pub model: Model,
    pub cups: [Cup; 3],
    pub drain_g: f64,
    pub discarded_g: f64,
    pub served_g: f64,
    pub dose_controls: [DoseControl; 2],
    pub shot_doses_s: [[f64; 2]; 2],
    pub hot_water_dose_s: f64,
    pub filters: [GuidedFilter; 2],
    pub power: Power,
    pub water_available: bool,
    pub coffee_c: f64,
    pub steam_c: f64,
    pub heater_w: f64,
    pub input_j: f64,
    pub loss_j: f64,
    pub drawn_water_g: f64,
    pub grounds_exchange_j: f64,
    pub shots: [Dispense; 2],
    pub hot_water: Dispense,
    pub steam_open: [bool; 2],
    pub brew_pressure_bar: [f64; 2],
    pub steam_pressure_bar: f64,
}
impl Espresso {
    pub fn new(spec: &EspressoDescriptor) -> Self {
        Self {
            model: Model::from_descriptor(spec),
            cups: std::array::from_fn(|_| Cup {
                position: CupPosition::Placed,
                mass_g: 0.,
                temperature_c: 20.,
                travel_m: 0.,
                travel_setpoint_m: 0.,
                support_n: 0.,
            }),
            drain_g: 0.,
            discarded_g: 0.,
            served_g: 0.,
            dose_controls: [DoseControl::Manual; 2],
            shot_doses_s: [[12., 25.]; 2],
            hot_water_dose_s: 15.,
            filters: std::array::from_fn(|_| GuidedFilter {
                target: PortafilterPosition::Locked,
                lift_setpoint_m: 0.,
            }),
            power: Power::Off,
            water_available: true,
            coffee_c: 20.,
            steam_c: 20.,
            heater_w: 0.,
            input_j: 0.,
            loss_j: 0.,
            drawn_water_g: 0.,
            grounds_exchange_j: 0.,
            shots: [Dispense::Idle, Dispense::Idle],
            hot_water: Dispense::Idle,
            steam_open: [false; 2],
            brew_pressure_bar: [0.; 2],
            steam_pressure_bar: 0.,
        }
    }
    pub fn busy(&self) -> bool {
        self.hot_water.active()
            || self.shots.iter().any(Dispense::active)
            || self.steam_open.iter().any(|value| *value)
    }
    pub fn ready(&self) -> bool {
        matches!(self.power, Power::On { coffee_c, steam_c } if self.water_available && self.coffee_c >= coffee_c - 1. && self.steam_c >= steam_c - 2.)
    }
    pub fn complete(&self) -> bool {
        let flows = [&self.shots[0], &self.shots[1], &self.hot_water];
        !self.steam_open.iter().any(|open| *open)
            && flows
                .iter()
                .all(|flow| matches!(flow, Dispense::Idle | Dispense::Complete { .. }))
            && flows
                .iter()
                .any(|flow| matches!(flow, Dispense::Complete { .. }))
    }

    pub fn timer_text(&self, group: Group) -> String {
        if !matches!(self.power, Power::On { .. }) {
            return String::new();
        }
        // Step accumulation can finish a whole second a few ulps below it.
        format!(
            "{:02.0}",
            (self.shots[group.index()].elapsed() + 1e-8).floor()
        )
    }
    pub fn start(
        &mut self,
        spec: &EspressoDescriptor,
        program: &Program,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        match *program {
            Program::EspressoShotPreset { group, slot } => {
                spec.require_group(group)?;
                self.start(
                    spec,
                    &Program::EspressoShot {
                        group,
                        duration_s: self.shot_doses_s[group.index()][slot.index()],
                        flow_rate_g_s: None,
                    },
                    engine,
                )?;
                self.dose_controls[group.index()] = match slot {
                    DoseSlot::One => DoseControl::One,
                    DoseSlot::Two => DoseControl::Two,
                };
                return self.press_dose(spec, engine, group, true);
            }
            Program::EspressoHotWaterPreset => {
                return self.start(
                    spec,
                    &Program::EspressoHotWater {
                        duration_s: self.hot_water_dose_s,
                    },
                    engine,
                );
            }
            Program::EspressoWarmup { coffee_c, steam_c } => {
                ensure!(
                    self.water_available && !self.busy(),
                    "Restore water and stop dispensing before warm-up"
                );
                self.power = Power::On { coffee_c, steam_c };
                if spec.has_power_actuator {
                    engine.control(&spec.part("power_control"), spec.power_travel)?;
                }
            }
            Program::EspressoShot {
                group,
                duration_s,
                flow_rate_g_s,
            } => {
                spec.require_group(group)?;
                ensure!(self.ready(), "Warm both boilers before a shot");
                if spec.drip_tray_actuator.is_some() {
                    ensure!(
                        engine.joint(&spec.part("drip_tray_slide"))?.0 <= 0.01,
                        "Close the drip tray before dispensing"
                    );
                }
                ensure!(
                    self.locked(spec, engine, group)?,
                    "Seat and lock the selected portafilter before dispensing"
                );
                ensure!(
                    !self.shots[group.index()].active(),
                    "The selected group is already dispensing"
                );
                self.shots[group.index()] = Dispense::Dispensing {
                    elapsed_s: 0.,
                    duration_s,
                    delivered_g: 0.,
                    flow_rate_g_s,
                };
                self.dose_controls[group.index()] = DoseControl::Manual;
                self.press_dose(spec, engine, group, true)?;
            }
            Program::EspressoHotWater { duration_s } => {
                ensure!(self.ready(), "Warm both boilers before hot water");
                if spec.drip_tray_actuator.is_some() {
                    ensure!(
                        engine.joint(&spec.part("drip_tray_slide"))?.0 <= 0.01,
                        "Close the drip tray before dispensing"
                    );
                }
                ensure!(!self.hot_water.active(), "Hot water is already dispensing");
                self.hot_water = Dispense::Dispensing {
                    elapsed_s: 0.,
                    duration_s,
                    delivered_g: 0.,
                    flow_rate_g_s: None,
                };
                if let Some(actuator) = &spec.hot_water_actuator {
                    engine.control(actuator, spec.water_travel)?;
                }
            }
            _ => bail!("Select an espresso program"),
        }
        Ok(())
    }
    fn outlet_active(&self, outlet: Outlet) -> bool {
        match outlet {
            Outlet::Left => self.shots[0].active(),
            Outlet::Right => self.shots[1].active(),
            Outlet::HotWater => self.hot_water.active(),
        }
    }
    pub fn move_cup(
        &mut self,
        spec: &EspressoDescriptor,
        outlet: Outlet,
        position: CupPosition,
    ) -> Result<()> {
        spec.require_outlet(outlet)?;
        ensure!(
            !self.outlet_active(outlet),
            "Stop the selected outlet before moving its cup"
        );
        if matches!(position, CupPosition::Placed) && outlet.index() < 2 {
            ensure!(
                matches!(
                    self.filters[outlet.index()].target,
                    PortafilterPosition::Locked | PortafilterPosition::Unlocked
                ),
                "Raise the portafilter before placing its cup"
            );
        }
        self.cups[outlet.index()].position = position;
        Ok(())
    }
    pub fn empty_cup(
        &mut self,
        spec: &EspressoDescriptor,
        outlet: Outlet,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        spec.require_outlet(outlet)?;
        let cup = &mut self.cups[outlet.index()];
        ensure!(
            matches!(cup.position, CupPosition::Removed) && cup.travel_m >= 0.179,
            "Remove the cup before emptying it"
        );
        self.discarded_g += cup.mass_g;
        cup.mass_g = 0.;
        if spec.has_guided_cups {
            engine.set_cup_contents(
                &spec.part(&format!("{}_cup", outlet.label())),
                0.,
                spec.cup_radius_m,
            )?;
        }
        Ok(())
    }
    pub fn serve_cup(
        &mut self,
        spec: &EspressoDescriptor,
        outlet: Outlet,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        spec.require_outlet(outlet)?;
        ensure!(
            !self.outlet_active(outlet),
            "Stop dispensing before serving"
        );
        let cup = &mut self.cups[outlet.index()];
        ensure!(
            matches!(cup.position, CupPosition::Removed) && cup.travel_m >= 0.179,
            "Remove the cup before serving"
        );
        self.served_g += cup.mass_g;
        cup.mass_g = 0.;
        if spec.has_guided_cups {
            engine.set_cup_contents(
                &spec.part(&format!("{}_cup", outlet.label())),
                0.,
                spec.cup_radius_m,
            )?;
        }
        Ok(())
    }
    fn press_dose(
        &self,
        spec: &EspressoDescriptor,
        engine: &mut ApplianceEngine,
        group: Group,
        active: bool,
    ) -> Result<()> {
        if !spec.has_dose_actuators {
            return Ok(());
        }
        for index in 1..=3 {
            engine.control(
                &spec.part(&format!("{}_dose_{index}_control", group.label())),
                if active && index == self.dose_controls[group.index()].index() {
                    -0.001
                } else {
                    0.
                },
            )?;
        }
        Ok(())
    }
    pub fn set_shot_dose(
        &mut self,
        spec: &EspressoDescriptor,
        group: Group,
        slot: DoseSlot,
        duration_s: f64,
    ) -> Result<()> {
        spec.require_group(group)?;
        range(duration_s, 1., 60.)?;
        ensure!(
            !self.shots[group.index()].active(),
            "Stop the group before programming its dose"
        );
        self.shot_doses_s[group.index()][slot.index()] = duration_s;
        Ok(())
    }
    pub fn set_hot_water_dose(&mut self, duration_s: f64) -> Result<()> {
        range(duration_s, 1., 60.)?;
        ensure!(
            !self.hot_water.active(),
            "Stop hot water before programming its dose"
        );
        self.hot_water_dose_s = duration_s;
        Ok(())
    }
    pub fn stop(&mut self, spec: &EspressoDescriptor, engine: &mut ApplianceEngine) -> Result<()> {
        self.stop_hot_water(spec, engine)?;
        self.power = Power::Off;
        self.heater_w = 0.;
        for &group in &spec.groups {
            self.shots[group.index()].interrupt();
            self.steam_open[group.index()] = false;
            engine.control(spec.steam_actuator(group)?, 0.)?;
            self.press_dose(spec, engine, group, false)?;
        }
        if spec.has_power_actuator {
            engine.control(&spec.part("power_control"), 0.)?;
        }
        Ok(())
    }
    pub fn stop_hot_water(
        &mut self,
        spec: &EspressoDescriptor,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        self.hot_water.interrupt();
        if let Some(actuator) = &spec.hot_water_actuator {
            engine.control(actuator, 0.)?;
        }
        Ok(())
    }
    pub fn stop_shot(
        &mut self,
        spec: &EspressoDescriptor,
        group: Group,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        spec.require_group(group)?;
        self.shots[group.index()].interrupt();
        self.press_dose(spec, engine, group, false)
    }
    pub fn wand(
        &self,
        spec: &EspressoDescriptor,
        group: Group,
        angle_degrees: f64,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        spec.require_group(group)?;
        range(
            angle_degrees,
            spec.wand_range_deg[0],
            spec.wand_range_deg[1],
        )?;
        ensure!(
            !self.steam_open[group.index()],
            "Close steam before moving the wand in this rehearsal"
        );
        engine.control(spec.wand_actuator(group)?, angle_degrees.to_radians())
    }
    pub fn water(
        &mut self,
        spec: &EspressoDescriptor,
        available: bool,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        self.water_available = available;
        if !available {
            self.stop(spec, engine)?;
            self.power = Power::NoWater;
        }
        Ok(())
    }
    pub fn steam(
        &mut self,
        spec: &EspressoDescriptor,
        group: Group,
        open: bool,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        spec.require_group(group)?;
        if open {
            ensure!(self.ready(), "Warm both boilers before opening steam");
        }
        engine.control(
            spec.steam_actuator(group)?,
            if open { spec.steam_travel } else { 0. },
        )?;
        self.steam_open[group.index()] = open;
        Ok(())
    }
    pub fn portafilter(
        &mut self,
        spec: &EspressoDescriptor,
        group: Group,
        position: PortafilterPosition,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        spec.require_group(group)?;
        ensure!(
            !self.shots[group.index()].active() && self.brew_pressure_bar[group.index()] < 0.2,
            "Stop dispensing and wait for group pressure to decay before portafilter handling"
        );
        if let Some(free) = &spec.free_portafilter {
            let (pos, quat) = engine.body_pose(&free.body)?;
            let seat = engine.site(&free.seat_site)?;
            let sign = if quat[0] < 0. { -1. } else { 1. };
            let twist = 2. * (sign * quat[3]).atan2(sign * quat[0]);
            let lift = pos[2] - seat[2];
            match position {
                PortafilterPosition::Unlocked => {
                    ensure!(lift.abs() < 0.005, "Seat the portafilter before turning it");
                }
                PortafilterPosition::Removed => {
                    ensure!(
                        self.cups[0].travel_m >= 0.179,
                        "Remove the cup before lowering the portafilter"
                    );
                    ensure!(twist < -0.45, "Unlock the portafilter before lowering it");
                }
                PortafilterPosition::Seated => {
                    ensure!(
                        twist < -0.45,
                        "Keep the portafilter unlocked during seating"
                    );
                }
                PortafilterPosition::Locked => {
                    ensure!(
                        lift.abs() < 0.005 && (pos[1] - seat[1]).abs() < 0.02,
                        "Raise and seat the portafilter before locking"
                    );
                }
            }
            self.filters[0].target = position;
            return Ok(());
        }
        let prefix = &spec.prefix;
        let label = group.label();
        let twist = engine.joint(&format!("{prefix}_{label}_lock"))?.0;
        let lift = engine.joint(&format!("{prefix}_{label}_lift"))?.0;
        match position {
            PortafilterPosition::Unlocked => {
                ensure!(lift.abs() < 0.003, "Seat the portafilter before turning it");
                engine.control(&format!("{prefix}_{label}_lock_control"), -0.61)?;
            }
            PortafilterPosition::Removed => {
                ensure!(
                    self.cups[group.index()].travel_m >= 0.179,
                    "Remove the cup before lowering the portafilter"
                );
                ensure!(twist < -0.55, "Unlock the portafilter before lowering it");
            }
            PortafilterPosition::Seated => {
                ensure!(
                    twist < -0.55,
                    "Keep the portafilter unlocked during seating"
                );
            }
            PortafilterPosition::Locked => {
                ensure!(
                    lift.abs() < 0.003,
                    "Raise and seat the portafilter before locking"
                );
                engine.control(&format!("{prefix}_{label}_lock_control"), 0.)?;
            }
        }
        self.filters[group.index()].target = position;
        Ok(())
    }
    pub(crate) fn before_step(
        &self,
        spec: &EspressoDescriptor,
        hand: &Hand,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        let Some(free) = &spec.free_portafilter else {
            return Ok(());
        };
        if !matches!(hand, Hand::Released) {
            return Ok(());
        }
        let (pos, quat) = engine.body_pose(&free.body)?;
        let seat = engine.site(&free.seat_site)?;
        let unlocked_orientation = [(-0.275_f64).cos(), 0., 0., (-0.275_f64).sin()];
        match self.filters[0].target {
            PortafilterPosition::Unlocked => apply_pose_wrench(
                engine,
                &free.body,
                [seat[0], seat[1] - 0.012, seat[2] + 0.001],
                unlocked_orientation,
            ),
            PortafilterPosition::Removed => {
                let target = if pos[1] > seat[1] - 0.059 {
                    [seat[0], seat[1] - 0.072, seat[2] + 0.001]
                } else {
                    [seat[0], seat[1] - 0.072, seat[2] - 0.079]
                };
                apply_pose_wrench(engine, &free.body, target, unlocked_orientation)
            }
            PortafilterPosition::Seated => {
                let target = if pos[2] < seat[2] - 0.002 {
                    [seat[0], seat[1] - 0.072, seat[2] + 0.001]
                } else {
                    [seat[0], seat[1] - 0.012, seat[2] + 0.001]
                };
                apply_pose_wrench(engine, &free.body, target, unlocked_orientation)
            }
            PortafilterPosition::Locked => {
                let distance = norm3(sub3(pos, seat));
                let angle = 2. * quat[0].abs().clamp(0., 1.).acos();
                if distance < 0.002 && angle < 0.02 || distance >= 0.03 {
                    engine.apply_force(&free.body, [0.; 6])
                } else {
                    let target = if angle > 0.12 {
                        [seat[0], seat[1] - 0.012, seat[2] + 0.001]
                    } else {
                        [seat[0], seat[1], seat[2] + 0.0002]
                    };
                    apply_pose_wrench(engine, &free.body, target, [1., 0., 0., 0.])
                }
            }
        }
    }
    fn locked(
        &self,
        spec: &EspressoDescriptor,
        engine: &ApplianceEngine,
        group: Group,
    ) -> Result<bool> {
        if !spec.groups.contains(&group) {
            return Ok(false);
        }
        if let Some(free) = &spec.free_portafilter {
            let (pos, quat) = engine.body_pose(&free.body)?;
            let seat = engine.site(&free.seat_site)?;
            let vel = engine.body_velocity(&free.body)?;
            let distance = norm3(sub3(pos, seat));
            let angle = 2. * quat[0].abs().clamp(0., 1.).acos();
            let speed = vel.iter().map(|v| v * v).sum::<f64>().sqrt();
            return Ok(
                matches!(self.filters[0].target, PortafilterPosition::Locked)
                    && distance < 0.005
                    && angle < 0.08
                    && speed < 0.05,
            );
        }
        let prefix = &spec.prefix;
        let label = group.label();
        let (lock, speed) = engine.joint(&format!("{prefix}_{label}_lock"))?;
        let (lift, velocity) = engine.joint(&format!("{prefix}_{label}_lift"))?;
        Ok(matches!(
            self.filters[group.index()].target,
            PortafilterPosition::Locked
        ) && lock.abs() < 0.03
            && lift.abs() < 0.003
            && speed.abs() < 0.05
            && velocity.abs() < 0.01)
    }
    pub fn step(
        &mut self,
        spec: &EspressoDescriptor,
        engine: &mut ApplianceEngine,
        contents: &mut Contents,
    ) -> Result<()> {
        let prefix = &spec.prefix;
        let dt = engine.timestep();
        let mut water_kg = 0.;
        let mut delivered_g = [0.; 3];
        for &group in &spec.groups {
            let index = group.index();
            let filter = &mut self.filters[index];
            let target = if matches!(filter.target, PortafilterPosition::Removed) {
                -0.1
            } else {
                0.
            };
            filter.lift_setpoint_m +=
                (target - filter.lift_setpoint_m).clamp(-0.04 * dt, 0.04 * dt);
            if spec.free_portafilter.is_none() {
                engine.control(
                    &format!("{prefix}_{}_lift_control", group.label()),
                    filter.lift_setpoint_m,
                )?;
            }
            if self.shots[index].active()
                && (!self.water_available || !self.locked(spec, engine, group)?)
            {
                self.shots[index].interrupt();
            }
            delivered_g[index] = self.shots[index].step(dt, 2.);
            water_kg += delivered_g[index] / 1000.;
            let active = self.shots[index].active();
            let target = if active { 9. } else { 0. };
            self.brew_pressure_bar[index] +=
                (target - self.brew_pressure_bar[index]) * (1. - (-dt / 0.3).exp());
            self.press_dose(spec, engine, group, active)?;
        }
        // Assumed 10 g/s hot-water flow, replenished with 20 C inlet water.
        delivered_g[2] = self.hot_water.step(dt, 10.);
        let hot_water_kg = delivered_g[2] / 1000.;
        for &outlet in &spec.outlets {
            let cup = &mut self.cups[outlet.index()];
            let target = match cup.position {
                CupPosition::Placed => 0.,
                CupPosition::Removed => 0.18,
            };
            cup.travel_setpoint_m += (target - cup.travel_setpoint_m).clamp(-0.04 * dt, 0.04 * dt);
            if spec.has_guided_cups {
                cup.travel_m = engine
                    .joint(&format!("{prefix}_{}_cup_travel", outlet.label()))?
                    .0;
                engine.control(
                    &format!("{prefix}_{}_cup_control", outlet.label()),
                    cup.travel_setpoint_m,
                )?;
            } else {
                cup.travel_m = cup.travel_setpoint_m;
            }
            let inlet_c = match outlet {
                Outlet::HotWater => self.steam_c.min(100.),
                _ => self.coffee_c,
            };
            self.drain_g += cup.collect(delivered_g[outlet.index()], inlet_c, dt);
            if spec.has_guided_cups {
                engine.set_cup_contents(
                    &format!("{prefix}_{}_cup", outlet.label()),
                    cup.mass_g,
                    spec.cup_radius_m,
                )?;
                cup.support_n =
                    engine.support_force(&format!("{prefix}_{}_cup_contact", outlet.label()))?;
            } else {
                cup.support_n = if cup.travel_m < 0.001 {
                    (0.2 + cup.mass_g / 1000.) * 9.81
                } else {
                    0.
                };
            }
        }
        if let Some(actuator) = &spec.hot_water_actuator {
            engine.control(
                actuator,
                if self.hot_water.active() {
                    spec.water_travel
                } else {
                    0.
                },
            )?;
        }
        let steam_count = self.steam_open.iter().filter(|open| **open).count() as f64;
        let steam_kg = steam_count * 0.0008 * dt;
        let coffee_draw = water_kg * 4180. * (self.coffee_c - 20.).max(0.);
        let steam_draw = steam_kg * (2_257_000. + 4180. * (self.steam_c - 20.).max(0.))
            + hot_water_kg * 4180. * (self.steam_c - 20.).max(0.);
        self.drawn_water_g += (water_kg + steam_kg + hot_water_kg) * 1000.;
        let coffee_loss = 2. * (self.coffee_c - 20.);
        let steam_loss = 3. * (self.steam_c - 20.);
        let (coffee_w, steam_w) = match self.power {
            Power::On { coffee_c, steam_c } if self.water_available => {
                let coffee = ((coffee_c - self.coffee_c) * 1500.).clamp(0., 1600.);
                let steam = ((steam_c - self.steam_c) * 2000.).clamp(0., spec.maximum_w - coffee);
                (coffee, steam)
            }
            _ => (0., 0.),
        };
        self.heater_w = coffee_w + steam_w;
        self.coffee_c += ((coffee_w - coffee_loss) * dt - coffee_draw) / spec.coffee_capacity_j_k;
        self.steam_c += ((steam_w - steam_loss) * dt - steam_draw) / spec.steam_capacity_j_k;
        self.input_j += self.heater_w * dt;
        self.loss_j += (coffee_loss + steam_loss) * dt + coffee_draw + steam_draw;
        if self.locked(spec, engine, Group::Left)? {
            self.grounds_exchange_j +=
                contents.exchange(&mut self.coffee_c, spec.coffee_capacity_j_k, 2., dt)?;
        }
        // Approximate saturation-pressure indicator, not a thermodynamic solver.
        self.steam_pressure_bar = ((self.steam_c - 100.) * 0.048).max(0.);
        if let Some(gauge) = &spec.coffee_pressure_actuator {
            engine.control(
                &gauge.name,
                self.brew_pressure_bar.iter().copied().fold(0., f64::max) / gauge.max_bar
                    * gauge.scale,
            )?;
        }
        if let Some(gauge) = &spec.steam_pressure_actuator {
            engine.control(
                &gauge.name,
                self.steam_pressure_bar / gauge.max_bar * gauge.scale,
            )?;
        }
        Ok(())
    }
    pub fn validate(&self, spec: &EspressoDescriptor) -> Result<()> {
        for cup in &self.cups {
            range(cup.mass_g, 0., 250.)?;
            range(cup.temperature_c, 0., 130.)?;
            range(cup.travel_m, -0.001, 0.181)?;
            range(cup.travel_setpoint_m, 0., 0.18)?;
            range(cup.support_n, -1., 100.)?;
        }
        range(self.drain_g, 0., 1e15)?;
        range(self.discarded_g, 0., 1e15)?;
        range(self.served_g, 0., 1e15)?;
        for doses in self.shot_doses_s {
            for duration in doses {
                range(duration, 1., 60.)?;
            }
        }
        range(self.hot_water_dose_s, 1., 60.)?;
        for filter in &self.filters {
            range(filter.lift_setpoint_m, -0.1, 0.)?;
        }
        range(self.coffee_c, 0., 150.)?;
        range(self.steam_c, 0., 160.)?;
        range(self.heater_w, 0., spec.maximum_w)?;
        for energy in [self.input_j, self.drawn_water_g] {
            range(energy, 0., 1e15)?;
        }
        // Cold contents can draw a boiler below ambient, making net loss negative.
        range(self.loss_j, -1e15, 1e15)?;
        for pressure in self.brew_pressure_bar {
            range(pressure, 0., 9.001)?;
        }
        range(self.steam_pressure_bar, 0., 3.)?;
        range(self.grounds_exchange_j, -1e15, 1e15)?;
        if let Power::On { coffee_c, steam_c } = self.power {
            range(coffee_c, 85., 96.)?;
            range(steam_c, 110., 130.)?;
            ensure!(
                self.water_available,
                "Powered espresso checkpoint needs water"
            );
        }
        ensure!(
            !self.busy() || matches!(self.power, Power::On { .. }),
            "Dispensing requires power"
        );
        for shot in &self.shots {
            shot.validate(120.)?;
        }
        if !spec.groups.contains(&Group::Right) {
            ensure!(
                matches!(self.shots[1], Dispense::Idle)
                    && !self.steam_open[1]
                    && self.brew_pressure_bar[1] == 0.
                    && self.cups[1].mass_g == 0.,
                "Single-group espresso checkpoint cannot contain right-group activity"
            );
        }
        self.hot_water.validate(600.)?;
        Ok(())
    }
}
