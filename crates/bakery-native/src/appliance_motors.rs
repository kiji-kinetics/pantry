//! Motor control, placement gates and ingredient work for removable vessels,
//! driven purely by verified descriptors in `assets/bakery-mujoco/appliances.json`.
use crate::{
    appliance_descriptors::{
        ApplianceDescriptor, MotorDescriptor, MotorModeDescriptor, PlacementGateDescriptor,
    },
    appliances::{Contents, Program, Vessel, rpm},
    native::ApplianceEngine,
};
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use std::f64::consts::TAU;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum MotorState {
    Ready,
    Running {
        target_rpm: f64,
        remaining_s: f64,
        elapsed_s: f64,
        stalled_s: f64,
    },
    Paused {
        target_rpm: f64,
        remaining_s: f64,
        reason: String,
    },
    Complete,
    Fault {
        reason: String,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MotorController {
    pub state: MotorState,
    pub command_rpm: f64,
    pub turns: f64,
    pub work_j: f64,
    pub load_work_j: f64,
    pub base_damping: f64,
}

pub fn measured_rpm(spec: &MotorDescriptor, engine: &ApplianceEngine) -> Result<f64> {
    let mut omega = engine.joint(&spec.shaft_joint)?.1;
    if let Some(orbit) = &spec.orbit_joint {
        omega += engine.joint(orbit)?.1;
    }
    Ok(rpm(omega))
}

pub fn placement<'a>(
    descriptor: &'a ApplianceDescriptor,
    engine: &ApplianceEngine,
    vessel: &Vessel,
) -> Result<Option<&'a str>> {
    let spec = descriptor.require_motor()?;
    for gate in &spec.gates {
        let tripped = match gate {
            PlacementGateDescriptor::VesselSeated { .. } => !vessel.seated(descriptor, engine)?,
            PlacementGateDescriptor::Coupling { name, .. } => !engine.coupling(name)?,
            PlacementGateDescriptor::XorCoupling { first, second, .. } => {
                engine.coupling(first)? == engine.coupling(second)?
            }
            PlacementGateDescriptor::JointAbsMax { joint, limit, .. } => {
                engine.joint(joint)?.0.abs() > *limit
            }
            PlacementGateDescriptor::JointMax { joint, limit, .. } => {
                engine.joint(joint)?.0 > *limit
            }
            PlacementGateDescriptor::JointMin { joint, limit, .. } => {
                engine.joint(joint)?.0 < *limit
            }
        };
        if tripped {
            let reason = match gate {
                PlacementGateDescriptor::VesselSeated { reason }
                | PlacementGateDescriptor::Coupling { reason, .. }
                | PlacementGateDescriptor::XorCoupling { reason, .. }
                | PlacementGateDescriptor::JointAbsMax { reason, .. }
                | PlacementGateDescriptor::JointMax { reason, .. }
                | PlacementGateDescriptor::JointMin { reason, .. } => reason.as_str(),
            };
            return Ok(Some(reason));
        }
    }
    Ok(None)
}

impl MotorController {
    pub fn new(spec: &MotorDescriptor, engine: &mut ApplianceEngine) -> Result<Self> {
        engine.actuator(&spec.drive_actuator, 0., 0., 0., 0.)?;
        if let Some(orbit) = &spec.orbit_actuator {
            engine.actuator(orbit, 0., 0., 0., 0.)?;
        }
        Ok(Self {
            state: MotorState::Ready,
            command_rpm: 0.,
            turns: 0.,
            work_j: 0.,
            load_work_j: 0.,
            base_damping: engine.damping(&spec.shaft_joint)?,
        })
    }
    pub fn busy(&self, spec: &MotorDescriptor, engine: &ApplianceEngine) -> Result<bool> {
        Ok(matches!(self.state, MotorState::Running { .. })
            || measured_rpm(spec, engine)?.abs() > 1.)
    }
    pub fn start(
        &mut self,
        descriptor: &ApplianceDescriptor,
        program: &Program,
        engine: &ApplianceEngine,
        vessel: &Vessel,
        contents: &Contents,
    ) -> Result<()> {
        program.validate(descriptor)?;
        let spec = descriptor.require_motor()?;
        ensure!(
            matches!(self.state, MotorState::Ready | MotorState::Complete),
            "Reset or resume the stopped motor before starting"
        );
        ensure!(
            measured_rpm(spec, engine)?.abs() <= 1.
                && placement(descriptor, engine, vessel)?.is_none(),
            "Restore and settle the complete motor assembly before starting"
        );
        let (target, duration) = match (program, &spec.mode) {
            (
                Program::Planetary {
                    setting,
                    duration_s,
                },
                MotorModeDescriptor::Planetary { speeds_rpm, .. },
            ) => (speeds_rpm[usize::from(*setting) - 1], *duration_s),
            (
                Program::Blend {
                    percent,
                    duration_s,
                },
                MotorModeDescriptor::Blend {
                    rpm_per_percent, ..
                },
            ) => (f64::from(*percent) * *rpm_per_percent, *duration_s),
            (Program::Grind { duration_s }, MotorModeDescriptor::Grind { rpm, .. }) => {
                (*rpm, *duration_s)
            }
            (Program::ColdMix { duration_s }, MotorModeDescriptor::Milk { rpm, .. }) => {
                (*rpm, *duration_s)
            }
            (
                Program::HeatedMix { .. },
                MotorModeDescriptor::Milk {
                    rpm,
                    heated_max_duration_s,
                    ..
                },
            ) => (*rpm, *heated_max_duration_s),
            _ => anyhow::bail!("Program does not operate an ingredient motor"),
        };
        if let Some([min_l, max_l]) = spec.volume_bounds_l {
            ensure!(
                contents
                    .batch()
                    .is_some_and(|batch| (min_l..=max_l).contains(&batch.volume())),
                "Load {:.0}–{:.0} ml before stirring",
                min_l * 1000.,
                max_l * 1000.
            );
        }
        self.state = MotorState::Running {
            target_rpm: target,
            remaining_s: duration,
            elapsed_s: 0.,
            stalled_s: 0.,
        };
        self.turns = 0.;
        self.work_j = 0.;
        Ok(())
    }
    pub fn stop(&mut self, spec: &MotorDescriptor, engine: &mut ApplianceEngine) -> Result<()> {
        if let MotorState::Running {
            target_rpm,
            remaining_s,
            ..
        } = self.state
        {
            self.state = if spec.pause_on_stop_or_gate {
                MotorState::Paused {
                    target_rpm,
                    remaining_s,
                    reason: "operator-stop".into(),
                }
            } else {
                MotorState::Ready
            };
        }
        self.disable(spec, engine)
    }
    pub fn disable(&mut self, spec: &MotorDescriptor, engine: &mut ApplianceEngine) -> Result<()> {
        self.command_rpm = 0.;
        set_power_button(spec, engine, false)?;
        let brake = if spec.brake_on_disable { spec.gain } else { 0. };
        engine.actuator(&spec.drive_actuator, 0., brake, 0., brake)?;
        if let Some(orbit) = &spec.orbit_actuator {
            engine.actuator(orbit, 0., brake, 0., brake)?;
        }
        Ok(())
    }
    pub fn reset(
        &mut self,
        descriptor: &ApplianceDescriptor,
        engine: &ApplianceEngine,
        vessel: &Vessel,
    ) -> Result<()> {
        let spec = descriptor.require_motor()?;
        ensure!(
            !self.busy(spec, engine)? && placement(descriptor, engine, vessel)?.is_none(),
            "Restore and settle the assembly before reset"
        );
        self.state = MotorState::Ready;
        Ok(())
    }
    pub fn resume(
        &mut self,
        descriptor: &ApplianceDescriptor,
        engine: &ApplianceEngine,
        vessel: &Vessel,
    ) -> Result<()> {
        ensure!(
            placement(descriptor, engine, vessel)?.is_none(),
            "Restore the mixer before resuming"
        );
        if let MotorState::Paused {
            target_rpm,
            remaining_s,
            ..
        } = self.state
        {
            self.state = MotorState::Running {
                target_rpm,
                remaining_s,
                elapsed_s: 0.,
                stalled_s: 0.,
            };
            Ok(())
        } else {
            anyhow::bail!("Resume requires a paused mixer")
        }
    }
    pub fn before_step(
        &mut self,
        descriptor: &ApplianceDescriptor,
        engine: &mut ApplianceEngine,
        vessel: &Vessel,
        contents: &Contents,
    ) -> Result<()> {
        let spec = descriptor.require_motor()?;
        self.check_placement(descriptor, engine, vessel)?;
        let coupled =
            !spec.pause_on_stop_or_gate || placement(descriptor, engine, vessel)?.is_none();
        let drag = if coupled {
            contents.drag(spec.drag)
        } else {
            0.
        };
        engine.set_damping(&spec.shaft_joint, self.base_damping + drag)?;
        if let MotorState::Running { target_rpm, .. } = self.state {
            set_power_button(spec, engine, true)?;
            let maximum = spec.ramp_rpm_s * engine.timestep();
            self.command_rpm += (target_rpm - self.command_rpm).clamp(-maximum, maximum);
            let omega = self.command_rpm / spec.divisor * TAU / 60.;
            engine.actuator(&spec.drive_actuator, omega, spec.gain, 0., spec.gain)?;
            if let Some(orbit) = &spec.orbit_actuator {
                engine.actuator(orbit, omega / 3., spec.gain, 0., spec.gain)?;
            }
        } else {
            self.disable(spec, engine)?;
        }
        Ok(())
    }
    fn check_placement(
        &mut self,
        descriptor: &ApplianceDescriptor,
        engine: &ApplianceEngine,
        vessel: &Vessel,
    ) -> Result<()> {
        let spec = descriptor.require_motor()?;
        if let (
            MotorState::Running {
                target_rpm,
                remaining_s,
                ..
            },
            Some(reason),
        ) = (&self.state, placement(descriptor, engine, vessel)?)
        {
            self.state = if spec.pause_on_stop_or_gate {
                MotorState::Paused {
                    target_rpm: *target_rpm,
                    remaining_s: *remaining_s,
                    reason: reason.into(),
                }
            } else {
                MotorState::Fault {
                    reason: reason.into(),
                }
            };
        }
        Ok(())
    }
    pub fn after_step(
        &mut self,
        descriptor: &ApplianceDescriptor,
        engine: &mut ApplianceEngine,
        vessel: &Vessel,
        contents: &mut Contents,
    ) -> Result<()> {
        let spec = descriptor.require_motor()?;
        let dt = engine.timestep();
        let speed = measured_rpm(spec, engine)?;
        self.turns += speed.abs() * dt / 60.;
        let omega = engine.joint(&spec.shaft_joint)?.1;
        let drag = engine.damping(&spec.shaft_joint)? - self.base_damping;
        let load_work = drag * omega * omega * dt;
        contents.heat(load_work)?;
        self.load_work_j += load_work;
        let drive_omega = match (&spec.orbit_joint, &spec.orbit_actuator) {
            (Some(orbit_joint), None) => engine.joint(orbit_joint)?.1,
            _ => omega,
        };
        let mut work = (engine.actuator_force(&spec.drive_actuator)? * drive_omega).max(0.) * dt;
        if let (Some(orbit_joint), Some(orbit_act)) = (&spec.orbit_joint, &spec.orbit_actuator) {
            let orbit_omega = engine.joint(orbit_joint)?.1;
            work += (engine.actuator_force(orbit_act)? * orbit_omega).max(0.) * dt;
        }
        self.work_j += work;
        self.check_placement(descriptor, engine, vessel)?;
        if let MotorState::Running {
            target_rpm,
            remaining_s,
            elapsed_s,
            stalled_s,
        } = &mut self.state
        {
            *remaining_s = (*remaining_s - dt).max(0.);
            *elapsed_s += dt;
            *stalled_s = if *elapsed_s > spec.stall_grace_s
                && speed.abs() < *target_rpm * spec.stall_ratio
            {
                *stalled_s + dt
            } else {
                0.
            };
            if *stalled_s >= spec.stall_debounce_s {
                self.state = MotorState::Fault {
                    reason: "SIM_STALL".into(),
                };
            } else if *remaining_s == 0. {
                self.state = MotorState::Complete;
            }
        }
        if !matches!(self.state, MotorState::Running { .. }) {
            self.disable(spec, engine)?;
            engine.forward();
        }
        Ok(())
    }
}

fn set_power_button(
    spec: &MotorDescriptor,
    engine: &mut ApplianceEngine,
    pressed: bool,
) -> Result<()> {
    if let Some(button) = &spec.power_button {
        engine.control(&button.actuator, if pressed { button.pressed } else { 0. })
    } else {
        Ok(())
    }
}
