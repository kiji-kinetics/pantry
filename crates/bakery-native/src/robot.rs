//! Data-driven articulated robot identities and signed descriptors loaded from
//! `assets/bakery-robots/robots.json` and each robot's `joints.json`.
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Deserializer, Serialize};
use std::{collections::BTreeMap, fmt, path::Path, str::FromStr};

use crate::{artifact::read_json, limits::Ratings};

/// Validated kebab-case robot slug (e.g. `"fairino-fr10"`).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(transparent)]
pub struct Robot(String);

impl Robot {
    pub fn fairino_fr10() -> Self {
        Self("fairino-fr10".to_owned())
    }

    pub fn parse(raw: &str) -> Result<Self> {
        Ok(Self(crate::artifact::parse_kebab_slug(raw, "robot slug")?))
    }

    pub fn slug(&self) -> &str {
        &self.0
    }

    pub fn is_fairino_fr10(&self) -> bool {
        self.0 == "fairino-fr10"
    }

    pub fn owns_geometry(&self, name: &str) -> bool {
        name.strip_prefix(self.slug())
            .is_some_and(|suffix| suffix.starts_with("__"))
    }
}

impl fmt::Display for Robot {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

impl FromStr for Robot {
    type Err = anyhow::Error;

    fn from_str(raw: &str) -> Result<Self> {
        Self::parse(raw)
    }
}

impl<'de> Deserialize<'de> for Robot {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Self::parse(&raw).map_err(serde::de::Error::custom)
    }
}

/// One robot row of `assets/bakery-robots/robots.json`.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RobotDescriptor {
    pub slug: Robot,
    pub joints_file: String,
    pub glb_file: String,
    pub base_body: String,
    pub spanner_supported: bool,
    pub spanner_door_supported: bool,
    pub pan_staging_supported: bool,
    pub pour_over_supported: bool,
}

#[derive(Deserialize)]
struct RobotCatalogFile {
    #[serde(rename = "$comment", default)]
    _comment: serde_json::Value,
    robots: Vec<RobotDescriptor>,
}

/// Loaded robot descriptor with its parsed `joints.json` ratings and GLB hash.
#[derive(Clone, Debug)]
pub struct RobotSpec {
    pub descriptor: RobotDescriptor,
    pub ratings: Ratings,
    pub glb_sha256: String,
}

impl RobotSpec {
    pub fn joint_names(&self) -> &[String; 6] {
        self.ratings.joint_names()
    }

    pub fn qualified_joint(&self, index: usize) -> String {
        format!(
            "{}__{}",
            self.descriptor.slug.slug(),
            self.ratings.joint_names()[index]
        )
    }
}

/// Registry of all robots signed in `assets/bakery-robots/robots.json`.
#[derive(Clone, Debug)]
pub struct RobotRegistry {
    by_slug: BTreeMap<String, RobotSpec>,
}

impl RobotRegistry {
    pub fn load(root: &Path, manifest_files: &BTreeMap<String, String>) -> Result<Self> {
        let catalog_path = "assets/bakery-robots/robots.json";
        ensure!(
            manifest_files.contains_key(catalog_path),
            "Asset manifest does not sign {catalog_path}"
        );
        let catalog: RobotCatalogFile = read_json(&root.join(catalog_path))?;
        ensure!(
            !catalog.robots.is_empty(),
            "{catalog_path} must declare at least one robot"
        );
        let mut by_slug = BTreeMap::new();
        for descriptor in catalog.robots {
            let slug = descriptor.slug.slug().to_owned();
            ensure!(
                !by_slug.contains_key(&slug),
                "Duplicate robot slug in {catalog_path}: {slug}"
            );
            ensure!(
                manifest_files.contains_key(&descriptor.joints_file),
                "Asset manifest does not sign {}",
                descriptor.joints_file
            );
            let glb_sha256 = manifest_files
                .get(&descriptor.glb_file)
                .with_context(|| format!("Asset manifest does not sign {}", descriptor.glb_file))?
                .clone();
            let joints_path = root.join(&descriptor.joints_file);
            crate::assets::require(&joints_path)?;
            let joints_bytes = std::fs::read(&joints_path)?;
            let ratings = Ratings::from_json(
                descriptor.slug.clone(),
                descriptor.joints_file.clone(),
                &joints_bytes,
            )?;
            by_slug.insert(
                slug,
                RobotSpec {
                    descriptor,
                    ratings,
                    glb_sha256,
                },
            );
        }
        Ok(Self { by_slug })
    }

    pub fn get(&self, robot: &Robot) -> Result<&RobotSpec> {
        let Some(spec) = self.by_slug.get(robot.slug()) else {
            bail!("Unknown robot: {}", robot.slug());
        };
        Ok(spec)
    }

    pub fn all(&self) -> impl Iterator<Item = &RobotSpec> {
        self.by_slug.values()
    }
}
