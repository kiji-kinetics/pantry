//! Generic articulated-fixture controller for non-powered or standby kitchen
//! fixtures (sinks, tables, shelves, POS registers, receipt printers, cash
//! drawers) defined declaratively in `assets/bakery-mujoco/appliances.json`.
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::{appliance_descriptors::FixtureDescriptor, appliances::range, native::ApplianceEngine};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Fixture {
    pub standby_w: f64,
    pub electric_j: f64,
    pub actuator_targets: BTreeMap<String, f64>,
}

impl Fixture {
    pub fn new(descriptor: &FixtureDescriptor) -> Self {
        Self {
            standby_w: descriptor.standby_w,
            electric_j: 0.,
            actuator_targets: BTreeMap::new(),
        }
    }

    pub fn set_actuator(
        &mut self,
        descriptor: &FixtureDescriptor,
        name: &str,
        target: f64,
        engine: &mut ApplianceEngine,
    ) -> Result<()> {
        let spec = descriptor
            .actuators
            .iter()
            .find(|entry| entry.name == name)
            .with_context(|| format!("Unknown fixture actuator: {name}"))?;
        range(target, spec.min, spec.max)?;
        engine.control(name, target)?;
        self.actuator_targets.insert(name.to_owned(), target);
        Ok(())
    }

    pub fn set_by_role(
        &mut self,
        descriptor: &FixtureDescriptor,
        roles: &[&str],
        open: bool,
        engine: &mut ApplianceEngine,
    ) -> Result<bool> {
        let mut matched = false;
        for spec in &descriptor.actuators {
            if roles.contains(&spec.role.as_str()) {
                let target = if open { spec.max } else { spec.min };
                engine.control(&spec.name, target)?;
                self.actuator_targets.insert(spec.name.clone(), target);
                matched = true;
            }
        }
        Ok(matched)
    }

    pub fn step(&mut self, descriptor: &FixtureDescriptor, engine: &ApplianceEngine) -> Result<()> {
        self.standby_w = descriptor.standby_w;
        self.electric_j += self.standby_w * engine.timestep();
        Ok(())
    }

    pub fn validate(&self, descriptor: &FixtureDescriptor) -> Result<()> {
        range(self.standby_w, 0., 10_000.)?;
        range(self.electric_j, 0., 1e15)?;
        for (name, &target) in &self.actuator_targets {
            let spec = descriptor
                .actuators
                .iter()
                .find(|entry| entry.name == *name)
                .with_context(|| format!("Unknown fixture actuator in checkpoint: {name}"))?;
            ensure!(
                target.is_finite() && (spec.min..=spec.max).contains(&target),
                "Fixture actuator {name} target out of bounds"
            );
        }
        Ok(())
    }
}
