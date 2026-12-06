//! The grinder of a station cell. The espresso and the pour-over stations each
//! dose with one; this module opens it, restores it and checks its dose
//! (Refactor 18, step 12; F38).

use crate::{
    appliance_motors::MotorState,
    appliance_run::{Action, Checkpoint, Controller, Initial, Lab},
    appliances::{Contents, Grinder},
};
use anyhow::{Result, bail, ensure};
use std::path::Path;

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

    fn dial_rad(self, model: Grinder) -> f64 {
        match self {
            Self::Espresso => model.espresso_dial_rad(),
            Self::PourOver => model.pour_over_dial_rad(),
        }
    }
}

/// A new, empty grinder at the dial of `station`, after 500 steps to settle.
/// The model must have the hash that the definition pins.
pub(crate) fn open(
    root: &Path,
    station: Station,
    model: Option<Grinder>,
    model_hash: Option<&str>,
) -> Result<Option<Lab>> {
    let Some(model) = model else {
        return Ok(None);
    };
    let mut grinder = Lab::open(
        root,
        Initial::Fresh {
            appliance: model.appliance(),
            contents: Contents::Empty,
        },
    )?;
    ensure!(
        Some(grinder.snapshot().model_hash.as_str()) == model_hash,
        "{} grinder model differs",
        station.title()
    );
    grinder.command(&Action::GrindDial {
        radians: station.dial_rad(model),
    })?;
    for _ in 0..500 {
        grinder.step()?;
    }
    Ok(Some(grinder))
}

/// The grinder of a station checkpoint: present exactly when the definition
/// names a model, with the pinned model hash.
pub(crate) fn restore(
    root: &Path,
    station: Station,
    model: Option<Grinder>,
    model_hash: Option<&str>,
    checkpoint: Option<Checkpoint>,
) -> Result<Option<Lab>> {
    match (model, checkpoint) {
        (Some(model), Some(checkpoint)) => {
            ensure!(
                Some(checkpoint.model_hash.as_str()) == model_hash
                    && checkpoint.appliance == model.appliance(),
                "Invalid {} grinder checkpoint",
                station.name()
            );
            Ok(Some(Lab::open(
                root,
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
