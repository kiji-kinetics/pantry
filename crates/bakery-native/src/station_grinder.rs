//! The grinder of a station cell. The espresso and the pour-over stations each
//! dose with one; this module opens it, restores it and checks its dose
//! (Refactor 18, step 12; F38; Plan 107 Track B Phase 3).

use crate::{
    appliance_descriptors::GrinderDescriptor,
    appliance_motors::MotorState,
    appliance_run::{Action, Checkpoint, Controller, Initial, Lab},
    appliances::{Contents, Grinder, Name},
    assets::Assets,
};
use anyhow::{Result, bail, ensure};

/// The station that doses: it sets the dial and names the station in a
/// refusal.
#[derive(Clone, Copy)]
pub(crate) enum Station {
    Espresso,
    PourOver,
}

impl Station {
    fn name(self) -> &'static str {
        match self {
            Self::Espresso => "espresso",
            Self::PourOver => "pour-over",
        }
    }

    fn title(self) -> &'static str {
        match self {
            Self::Espresso => "Espresso",
            Self::PourOver => "Pour-over",
        }
    }

    fn dial_rad(self, grinder: &GrinderDescriptor) -> f64 {
        match self {
            Self::Espresso => grinder.espresso_dial_rad,
            Self::PourOver => grinder.pour_over_dial_rad,
        }
    }
}

/// A new, empty grinder at the dial of `station`, after 500 steps to settle.
/// The model must have the hash that the definition pins.
pub(crate) fn open(
    assets: &Assets,
    station: Station,
    model: Option<&Grinder>,
    model_hash: Option<&str>,
) -> Result<Option<Lab>> {
    let Some(model) = model else {
        return Ok(None);
    };
    let (descriptor, grinder_desc) = assets.appliances().resolve_grinder(model.as_str())?;
    let mut grinder = Lab::open(
        assets,
        Initial::Fresh {
            appliance: Name::parse(&descriptor.name)?,
            contents: Contents::Empty,
        },
    )?;
    ensure!(
        Some(grinder.snapshot().model_hash.as_str()) == model_hash,
        "{} grinder model differs",
        station.title()
    );
    grinder.command(&Action::GrindDial {
        radians: station.dial_rad(grinder_desc),
    })?;
    let settle_steps = ((0.5 / grinder.timestep()).round() as usize).max(1);
    for _ in 0..settle_steps {
        grinder.step()?;
    }
    Ok(Some(grinder))
}

/// Advances a station grinder by one 2 ms station tick (two 1 ms steps or one 2 ms step).
pub(crate) fn step_station_tick(grinder: &mut Lab) -> Result<()> {
    let substeps = ((0.002 / grinder.timestep()).round() as usize).max(1);
    for _ in 0..substeps {
        grinder.step()?;
    }
    Ok(())
}

/// The grinder of a station checkpoint: present exactly when the definition
/// names a model, with the pinned model hash.
pub(crate) fn restore(
    assets: &Assets,
    station: Station,
    model: Option<&Grinder>,
    model_hash: Option<&str>,
    checkpoint: Option<Checkpoint>,
) -> Result<Option<Lab>> {
    match (model, checkpoint) {
        (Some(model), Some(checkpoint)) => {
            let (descriptor, _) = assets.appliances().resolve_grinder(model.as_str())?;
            ensure!(
                Some(checkpoint.model_hash.as_str()) == model_hash
                    && checkpoint.appliance.as_str() == descriptor.name,
                "Invalid {} grinder checkpoint",
                station.name()
            );
            Ok(Some(Lab::open(
                assets,
                Initial::Continue {
                    checkpoint: Box::new(checkpoint),
                },
            )?))
        }
        (None, None) => Ok(None),
        _ => bail!("{} grinder checkpoint mismatch", station.title()),
    }
}

/// Ends a dose: the motor finished with work done under load, and the ground
/// coffee leaves the grinder.
pub(crate) fn finish_dose(grinder: &mut Lab, station: Station) -> Result<()> {
    let snapshot = grinder.snapshot();
    let Controller::Motor { motor, .. } = snapshot.controller else {
        bail!("Missing {} grinder state", station.name())
    };
    ensure!(
        matches!(motor.state, MotorState::Complete) && motor.work_j > 0. && motor.load_work_j > 0.,
        "{} grinder did not finish the dose",
        station.title()
    );
    grinder.command(&Action::RemoveContents)?;
    Ok(())
}
