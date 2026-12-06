//! Appliance execution shares the native and Wasm runner, requests and checkpoints.
//! All appliance identities and capabilities come from verified
//! `assets/bakery-mujoco/appliances.json` (Plan 107 Track B Phase 3).
use crate::{
    appliance_descriptors::{ApplianceDescriptor, ApplianceFamily, MotorModeDescriptor},
    appliance_services::WashPart,
    native::ApplianceEngine,
};
use anyhow::{Result, bail, ensure};
use serde::{Deserialize, Deserializer, Serialize};
use std::{f64::consts::PI, fmt, path::Path, str::FromStr};

/// Validated kebab-case appliance identifier (e.g. `"maruzen-mbco-5e"`).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(transparent)]
pub struct Name(String);

impl Name {
    pub fn parse(raw: &str) -> Result<Self> {
        Ok(Self(crate::artifact::parse_kebab_slug(
            raw,
            "appliance name",
        )?))
    }

    pub fn folder(&self) -> &str {
        &self.0
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for Name {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

impl FromStr for Name {
    type Err = anyhow::Error;

    fn from_str(raw: &str) -> Result<Self> {
        Self::parse(raw)
    }
}

impl<'de> Deserialize<'de> for Name {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Self::parse(&raw).map_err(serde::de::Error::custom)
    }
}

/// Validated kebab-case burr grinder identifier (canonical name or alias, e.g.
/// `"option-o-lagom-casa"` or `"lagom-casa"`). Resolved against `ApplianceRegistry`.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(transparent)]
pub struct Grinder(String);

impl Grinder {
    pub fn parse(raw: &str) -> Result<Self> {
        Name::parse(raw).map(|name| Self(name.0))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for Grinder {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

impl FromStr for Grinder {
    type Err = anyhow::Error;

    fn from_str(raw: &str) -> Result<Self> {
        Self::parse(raw)
    }
}

impl<'de> Deserialize<'de> for Grinder {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Self::parse(&raw).map_err(serde::de::Error::custom)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Batch {
    identity: String,
    mass_kg: f64,
    temperature_c: f64,
    specific_heat: f64,
    density_kg_l: f64,
    resistance: f64,
}

impl Batch {
    pub(crate) fn espresso_dose_grams(identity: String, grams: f64) -> Self {
        Self {
            identity,
            mass_kg: grams / 1000.,
            temperature_c: 20.,
            specific_heat: 1500.,
            density_kg_l: 0.5,
            resistance: 0.,
        }
    }
    pub(crate) fn coffee_dose(identity: String, grams: f64, resistance: f64) -> Self {
        Self {
            identity,
            mass_kg: grams / 1000.,
            temperature_c: 20.,
            specific_heat: 1500.,
            density_kg_l: 0.5,
            resistance,
        }
    }
    pub fn validate(&self) -> Result<()> {
        ensure!(
            !self.identity.trim().is_empty() && self.identity.len() <= 128,
            "A batch needs a bounded identity"
        );
        ensure!(
            [
                self.mass_kg,
                self.temperature_c,
                self.specific_heat,
                self.density_kg_l,
                self.resistance
            ]
            .iter()
            .all(|x| x.is_finite()),
            "Batch values must be finite"
        );
        ensure!(
            self.mass_kg > 0.
                && self.specific_heat > 0.
                && self.density_kg_l > 0.
                && (-20. ..=300.).contains(&self.temperature_c)
                && (0. ..=100.).contains(&self.resistance),
            "Invalid batch properties"
        );
        Ok(())
    }
    pub fn capacity(&self) -> f64 {
        self.mass_kg * self.specific_heat
    }
    pub fn energy(&self) -> f64 {
        self.capacity() * self.temperature_c
    }
    pub fn volume(&self) -> f64 {
        self.mass_kg / self.density_kg_l
    }
    pub fn identity(&self) -> &str {
        &self.identity
    }
    pub fn mass(&self) -> f64 {
        self.mass_kg
    }
    pub fn temperature(&self) -> f64 {
        self.temperature_c
    }
    pub fn add_heat(&mut self, joules: f64) -> Result<()> {
        ensure!(joules.is_finite(), "Nonfinite batch heat exchange");
        self.temperature_c += joules / self.capacity();
        ensure!(
            self.temperature_c.is_finite(),
            "Nonfinite batch temperature"
        );
        Ok(())
    }
    pub fn split(self, identity: String, mass: f64) -> Result<(Self, Self)> {
        ensure!(
            mass.is_finite() && mass > 0. && mass < self.mass_kg,
            "Portion mass must be smaller than the original batch"
        );
        let portion = Self {
            identity,
            mass_kg: mass,
            ..self.clone()
        };
        portion.validate()?;
        ensure!(
            portion.identity != self.identity,
            "Portion identity must be distinct"
        );
        let retained = Self {
            mass_kg: self.mass_kg - mass,
            ..self
        };
        Ok((retained, portion))
    }
    pub fn combine(identity: String, first: Self, second: Self) -> Result<Self> {
        first.validate()?;
        second.validate()?;
        ensure!(
            first.identity != second.identity,
            "A batch cannot combine with itself"
        );
        let mass = first.mass_kg + second.mass_kg;
        let capacity = first.capacity() + second.capacity();
        let result = Self {
            identity,
            mass_kg: mass,
            temperature_c: (first.energy() + second.energy()) / capacity,
            specific_heat: capacity / mass,
            density_kg_l: mass / (first.volume() + second.volume()),
            resistance: (first.resistance * first.mass_kg + second.resistance * second.mass_kg)
                / mass,
        };
        result.validate()?;
        Ok(result)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Contents {
    Empty,
    Loaded { batch: Batch },
}
impl Contents {
    pub fn batch(&self) -> Option<&Batch> {
        match self {
            Self::Empty => None,
            Self::Loaded { batch } => Some(batch),
        }
    }
    pub fn heat(&mut self, energy: f64) -> Result<()> {
        match self {
            Self::Empty => Ok(()),
            Self::Loaded { batch } => batch.add_heat(energy),
        }
    }
    pub fn validate(&self, descriptor: &ApplianceDescriptor) -> Result<()> {
        if let Self::Loaded { batch } = self {
            ensure!(
                descriptor.has_payload,
                "This appliance does not hold ingredient contents"
            );
            let port = descriptor.require_port()?;
            batch.validate()?;
            ensure!(
                batch.volume() <= port.maximum_l,
                "Contents exceed the vessel fixture volume"
            );
        }
        Ok(())
    }
    pub fn apply(
        &self,
        descriptor: &ApplianceDescriptor,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        self.validate(descriptor)?;
        if !descriptor.has_payload {
            return Ok(());
        }
        let port = descriptor.require_port()?;
        match self {
            Self::Empty => engine.set_payload(0., port.radius, port.bottom, 0.),
            Self::Loaded { batch } => {
                engine.set_payload(batch.mass_kg, port.radius, port.bottom, batch.volume())
            }
        }
    }
    pub fn drag(&self, coefficient: f64) -> f64 {
        match self {
            Self::Empty => 0.,
            Self::Loaded { batch } => {
                coefficient
                    * batch.mass_kg
                    * batch.resistance
                    * ((20. - batch.temperature_c) / 60.).clamp(-2., 2.).exp()
            }
        }
    }
    pub fn exchange(
        &mut self,
        reservoir: &mut f64,
        capacity: f64,
        conductance: f64,
        dt: f64,
    ) -> Result<f64> {
        match self {
            Self::Empty => Ok(0.),
            Self::Loaded { batch } => {
                let inverse = 1. / batch.capacity() + 1. / capacity;
                let heat = (*reservoir - batch.temperature_c)
                    * -(-conductance * inverse * dt).exp_m1()
                    / inverse;
                batch.add_heat(heat)?;
                *reservoir -= heat / capacity;
                Ok(heat)
            }
        }
    }
}

/// The one hand of an appliance lab: released, or holding one part at a
/// pose target. A planetary mixer with equality attachments holds its
/// attachments instead (`attachment_holds` in `appliance_run.rs`), and its
/// hand stays released.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Hand {
    Released,
    Holding {
        part: HeldPart,
        position: [f64; 3],
        quaternion: [f64; 4],
    },
}

/// The part in the hand: the vessel of the lab (its port body) or a
/// dishwasher part.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum HeldPart {
    Vessel,
    Washer { part: WashPart },
}
impl HeldPart {
    pub fn body(self, descriptor: &ApplianceDescriptor) -> Result<&str> {
        match self {
            Self::Vessel => Ok(descriptor.require_port()?.body.as_str()),
            Self::Washer { part } => Ok(part.body()),
        }
    }
}

/// The drive coupling of a vessel that sits on a socket. The hand of the lab
/// moves the vessel; `apply` holds it in the hand, on the socket, or lets it
/// rest.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Vessel {
    pub coupled: bool,
}

impl Vessel {
    pub fn initial() -> Self {
        Self { coupled: true }
    }
    pub fn errors(
        &self,
        descriptor: &ApplianceDescriptor,
        engine: &ApplianceEngine,
    ) -> Result<(f64, f64, f64)> {
        let body = descriptor.require_port()?.body.as_str();
        let (position, quaternion) = engine.body_pose(body)?;
        let socket = engine.site(descriptor.seat_site())?;
        let speed = engine.body_velocity(body)?;
        Ok((
            norm3(sub3(position, socket)),
            2. * quaternion[0].abs().clamp(0., 1.).acos(),
            speed.iter().map(|v| v * v).sum::<f64>().sqrt(),
        ))
    }
    pub fn seated(
        &self,
        descriptor: &ApplianceDescriptor,
        engine: &ApplianceEngine,
    ) -> Result<bool> {
        let (position, angle, _) = self.errors(descriptor, engine)?;
        Ok(self.coupled && position < 0.003 && angle < 0.03)
    }
    pub fn apply(
        &mut self,
        hand: &Hand,
        descriptor: &ApplianceDescriptor,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        let body = descriptor.require_port()?.body.as_str();
        let (position, quaternion) = engine.body_pose(body)?;
        let velocity = engine.body_velocity(body)?;
        let mut force = [0.; 6];
        let target_quaternion = match *hand {
            Hand::Holding {
                part: HeldPart::Vessel,
                position: target,
                quaternion: orientation,
            } => {
                for axis in 0..3 {
                    force[axis] = (1800. * (target[axis] - position[axis])
                        - 80. * velocity[axis + 3])
                        .clamp(-80., 80.);
                }
                force[2] += engine.body_mass(body)? * 9.81;
                orientation
            }
            _ if self.coupled => {
                let (distance, angle, _) = self.errors(descriptor, engine)?;
                if distance > 0.006 || angle > 0.1 {
                    self.coupled = false;
                    return engine.apply_force(body, force);
                }
                let target = engine.site(descriptor.seat_site())?;
                for axis in 0..2 {
                    force[axis] = (2500. * (target[axis] - position[axis])
                        - 80. * velocity[axis + 3])
                        .clamp(-80., 80.);
                }
                [1., 0., 0., 0.]
            }
            _ => return engine.apply_force(body, force),
        };
        let error = rotation_error(target_quaternion, quaternion);
        for axis in 0..3 {
            force[axis + 3] = (100. * error[axis] - 0.2 * velocity[axis]).clamp(-5., 5.);
        }
        engine.apply_force(body, force)
    }
}

pub fn norm3(value: [f64; 3]) -> f64 {
    value.iter().map(|v| v * v).sum::<f64>().sqrt()
}
pub fn sub3(first: [f64; 3], second: [f64; 3]) -> [f64; 3] {
    [
        first[0] - second[0],
        first[1] - second[1],
        first[2] - second[2],
    ]
}
pub fn rotation_error(target: [f64; 4], current: [f64; 4]) -> [f64; 3] {
    let target = nalgebra::UnitQuaternion::from_quaternion(nalgebra::Quaternion::new(
        target[0], target[1], target[2], target[3],
    ));
    let current = nalgebra::UnitQuaternion::from_quaternion(nalgebra::Quaternion::new(
        current[0], current[1], current[2], current[3],
    ));
    (target * current.inverse()).scaled_axis().into()
}

pub fn apply_pose_wrench(
    engine: &mut ApplianceEngine,
    body: &str,
    target: [f64; 3],
    orientation: [f64; 4],
) -> Result<()> {
    let (position, quaternion) = engine.body_pose(body)?;
    let velocity = engine.body_velocity(body)?;
    let rotation = rotation_error(orientation, quaternion);
    let dt = engine.timestep();
    let min_inertia = engine.body_min_inertia(body)?;
    let angular_stiffness = (0.2 * min_inertia / (dt * dt)).min(20.);
    let angular_damping = (0.65 * min_inertia / dt).min(1.);
    let mut force = [0.; 6];
    for axis in 0..3 {
        force[axis] = 1800. * (target[axis] - position[axis]) - 100. * velocity[axis + 3];
        force[axis + 3] = (angular_stiffness * rotation[axis] - angular_damping * velocity[axis])
            .clamp(-10., 10.);
    }
    force[2] += engine.body_mass(body)? * 9.81;
    for value in &mut force[..3] {
        *value = value.clamp(-150., 150.);
    }
    engine.apply_force(body, force)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Program {
    EspressoShotPreset {
        group: crate::appliance_espresso::Group,
        slot: crate::appliance_espresso::DoseSlot,
    },
    EspressoHotWaterPreset,
    EspressoWarmup {
        coffee_c: f64,
        steam_c: f64,
    },
    EspressoHotWater {
        duration_s: f64,
    },
    EspressoShot {
        group: crate::appliance_espresso::Group,
        duration_s: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        flow_rate_g_s: Option<f64>,
    },
    Planetary {
        setting: u8,
        duration_s: f64,
    },
    Blend {
        percent: u8,
        duration_s: f64,
    },
    Grind {
        duration_s: f64,
    },
    ColdMix {
        duration_s: f64,
    },
    HeatedMix {
        target_c: f64,
    },
    HobPower {
        percent: f64,
        duration_s: f64,
    },
    HobTemperature {
        target_c: f64,
        duration_s: f64,
    },
    Preheat {
        target_c: f64,
    },
    Bake {
        target_c: f64,
        duration_s: f64,
    },
    Refrigerate,
    MakeIce,
    Weigh,
    Wash,
    PressDoughBlock {
        target_height_mm: f64,
        duration_s: f64,
    },
    SheetShortcrust {
        target_thickness_mm: f64,
        duration_s: f64,
    },
    DrapePuffLid {
        crimp_force_n: f64,
        duration_s: f64,
    },
}

impl Program {
    pub fn validate(&self, descriptor: &ApplianceDescriptor) -> Result<()> {
        match (descriptor.family, self) {
            (ApplianceFamily::Espresso, Self::EspressoShotPreset { group, .. }) => {
                descriptor.require_espresso()?.require_group(*group)?;
            }
            (ApplianceFamily::Espresso, Self::EspressoHotWaterPreset) => {}
            (ApplianceFamily::Espresso, Self::EspressoWarmup { coffee_c, steam_c }) => {
                range(*coffee_c, 85., 96.)?;
                range(*steam_c, 110., 130.)?;
            }
            (
                ApplianceFamily::Espresso,
                Self::EspressoShot {
                    group,
                    duration_s,
                    flow_rate_g_s,
                },
            ) => {
                descriptor.require_espresso()?.require_group(*group)?;
                range(*duration_s, 1., 60.)?;
                if let Some(rate) = flow_rate_g_s {
                    range(*rate, 0.5, 5.0)?;
                }
            }
            (ApplianceFamily::Espresso, Self::EspressoHotWater { duration_s }) => {
                range(*duration_s, 1., 60.)?;
            }
            (
                ApplianceFamily::Motor,
                Self::Planetary {
                    setting,
                    duration_s,
                },
            ) => {
                let MotorModeDescriptor::Planetary {
                    speeds_rpm,
                    max_duration_s,
                } = &descriptor.require_motor()?.mode
                else {
                    bail!("Program does not belong to this appliance");
                };
                ensure!(
                    *setting >= 1 && usize::from(*setting) <= speeds_rpm.len(),
                    "Choose mixer setting 1–{}",
                    speeds_rpm.len()
                );
                range(*duration_s, 1., *max_duration_s)?;
            }
            (
                ApplianceFamily::Motor,
                Self::Blend {
                    percent,
                    duration_s,
                },
            ) => {
                let MotorModeDescriptor::Blend {
                    min_percent,
                    max_percent,
                    max_duration_s,
                    ..
                } = &descriptor.require_motor()?.mode
                else {
                    bail!("Program does not belong to this appliance");
                };
                ensure!(
                    (*min_percent..=*max_percent).contains(percent),
                    "Choose blend percentage {min_percent}–{max_percent}"
                );
                range(*duration_s, 1., *max_duration_s)?;
            }
            (ApplianceFamily::Motor, Self::Grind { duration_s }) => {
                let MotorModeDescriptor::Grind { max_duration_s, .. } =
                    &descriptor.require_motor()?.mode
                else {
                    bail!("Program does not belong to this appliance");
                };
                range(*duration_s, 1., *max_duration_s)?;
            }
            (ApplianceFamily::Milk, Self::ColdMix { duration_s }) => {
                let MotorModeDescriptor::Milk {
                    cold_max_duration_s,
                    ..
                } = &descriptor.require_motor()?.mode
                else {
                    bail!("Program does not belong to this appliance");
                };
                range(*duration_s, 1., *cold_max_duration_s)?;
            }
            (ApplianceFamily::Milk, Self::HeatedMix { target_c }) => {
                let MotorModeDescriptor::Milk { target_c_range, .. } =
                    &descriptor.require_motor()?.mode
                else {
                    bail!("Program does not belong to this appliance");
                };
                range(*target_c, target_c_range[0], target_c_range[1])?;
            }
            (
                ApplianceFamily::Hob,
                Self::HobPower {
                    percent,
                    duration_s,
                },
            ) => {
                range(*percent, 1., 100.)?;
                range(*duration_s, 1., 10800.)?;
            }
            (
                ApplianceFamily::Hob,
                Self::HobTemperature {
                    target_c,
                    duration_s,
                },
            ) => {
                ensure!(
                    descriptor.require_hob()?.supports_temperature_mode,
                    "Program does not belong to this appliance"
                );
                range(*target_c, 45., 90.)?;
                range(*duration_s, 1., 10800.)?;
            }
            (ApplianceFamily::Oven, Self::Preheat { target_c }) => {
                let oven = descriptor.require_oven()?;
                range(*target_c, oven.temp_range_c[0], oven.temp_range_c[1])?;
            }
            (
                ApplianceFamily::Oven,
                Self::Bake {
                    target_c,
                    duration_s,
                },
            ) => {
                let oven = descriptor.require_oven()?;
                range(*target_c, oven.temp_range_c[0], oven.temp_range_c[1])?;
                range(
                    *duration_s,
                    oven.bake_duration_range_s[0],
                    oven.bake_duration_range_s[1],
                )?;
            }
            (ApplianceFamily::Refrigerator, Self::Refrigerate)
            | (ApplianceFamily::IceMaker, Self::MakeIce | Self::Refrigerate)
            | (ApplianceFamily::Scale, Self::Weigh)
            | (ApplianceFamily::Dishwasher, Self::Wash) => {}
            (
                ApplianceFamily::Pastry,
                Self::PressDoughBlock {
                    target_height_mm,
                    duration_s,
                },
            ) => {
                range(*target_height_mm, 16.0, 28.0)?;
                range(*duration_s, 0.4, 120.0)?;
            }
            (
                ApplianceFamily::Pastry,
                Self::SheetShortcrust {
                    target_thickness_mm,
                    duration_s,
                },
            ) => {
                range(*target_thickness_mm, 1.5, 8.0)?;
                range(*duration_s, 0.4, 120.0)?;
            }
            (
                ApplianceFamily::Pastry,
                Self::DrapePuffLid {
                    crimp_force_n,
                    duration_s,
                },
            ) => {
                range(*crimp_force_n, 10.0, 120.0)?;
                range(*duration_s, 0.4, 120.0)?;
            }
            _ => bail!("Program does not belong to this appliance"),
        }
        Ok(())
    }
}

pub fn range(value: f64, minimum: f64, maximum: f64) -> Result<()> {
    ensure!(
        value.is_finite() && (minimum..=maximum).contains(&value),
        "Value must be within {minimum}–{maximum}"
    );
    Ok(())
}

pub fn load_engine(root: &Path, name: &Name) -> Result<ApplianceEngine> {
    ApplianceEngine::load(
        &root
            .join("assets/bakery-mujoco")
            .join(name.folder())
            .join("native.xml"),
    )
}

pub fn rpm(omega: f64) -> f64 {
    omega * 60. / (2. * PI)
}
