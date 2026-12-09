//! The pinned manifest of the curated component packs (Plan 107 Phase 5,
//! D18). `component-packs.json` is compiled into the engine, and its SHA-256
//! is the engine's pin of every model input. A composed workcell names each
//! part by pack id and pack digest; the engine accepts no other part. The
//! list of the baked scenes (`assets.json`) is one pack of the manifest, so
//! the model hash of each baked cell stays the same.
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, path::Path, sync::OnceLock};

use crate::artifact::digest;

const MANIFEST: &str = include_str!("../component-packs.json");
const SCHEMA: &str = "component_packs.v1";
/// The pack that lists the baked scenes.
const SCENES: &str = "scenes/fr10-workcell-baked";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PackKind {
    Scenes,
    Robot,
    Gripper,
    Fixture,
    Appliance,
    Carrier,
    Station,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PackFile {
    pub path: String,
    pub sha256: String,
}

/// One curated pack: its files, the parameters that a composition reads,
/// and the digest that names both.
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Pack {
    pub id: String,
    pub kind: PackKind,
    pub files: Vec<PackFile>,
    pub parameters: serde_json::Value,
    pub digest: String,
}

/// The parameters of a robot pack.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RobotParameters {
    pub slug: crate::robot::Robot,
    pub model: String,
    /// The body that carries the tool flange, and the flange in its frame.
    pub flange_body: String,
    pub flange_offset: [f64; 3],
}

/// The parameters of a gripper pack.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GripperParameters {
    pub model: String,
    pub tool: String,
    /// The robots that this gripper mounts on.
    pub robots: Vec<crate::robot::Robot>,
}

/// The parameters of a pack with one model file.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelParameters {
    pub model: String,
}

/// What a layout names: a pack of the manifest, by id and digest.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct PackRef {
    pub id: String,
    pub digest: String,
}

impl Pack {
    /// The digest of the pack's list: its id, kind, files and parameters as
    /// JSON with sorted keys (`component-packs.mjs` writes the same text).
    fn computed_digest(&self) -> Result<String> {
        let content = serde_json::json!({
            "id": self.id,
            "kind": self.kind,
            "files": self.files,
            "parameters": self.parameters,
        });
        Ok(digest(serde_json::to_string(&content)?.as_bytes()))
    }

    pub fn parameters<T: serde::de::DeserializeOwned>(&self) -> Result<T> {
        serde_json::from_value(self.parameters.clone())
            .with_context(|| format!("Component pack {} has other parameters", self.id))
    }

    /// The bytes of one file of the pack, checked against its SHA-256.
    /// A file that is not present is refused as missing, so that the
    /// browser worker mounts its model pack.
    pub fn read(&self, root: &Path, path: &str) -> Result<Vec<u8>> {
        let file = self
            .files
            .iter()
            .find(|file| file.path == path)
            .with_context(|| format!("Component pack {} has no file {path}", self.id))?;
        let full = root.join(path);
        crate::assets::require(&full)?;
        let bytes = fs::read(&full)?;
        ensure!(
            digest(&bytes) == file.sha256,
            "Component file changed: {path}"
        );
        Ok(bytes)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ManifestFile {
    schema: String,
    packs: Vec<Pack>,
}

pub struct Manifest {
    packs: BTreeMap<String, Pack>,
}

impl Manifest {
    /// The manifest that this engine was built with.
    pub fn pinned() -> Result<&'static Self> {
        static PINNED: OnceLock<Result<Manifest, String>> = OnceLock::new();
        PINNED
            .get_or_init(|| Self::parse(MANIFEST).map_err(|error| error.to_string()))
            .as_ref()
            .map_err(|message| anyhow::anyhow!("{message}"))
    }

    fn parse(text: &str) -> Result<Self> {
        ensure!(
            digest(text.as_bytes()) == env!("BAKERY_COMPONENT_PACKS_HASH"),
            "Component pack manifest differs from this runner"
        );
        let file: ManifestFile = serde_json::from_str(text)?;
        ensure!(file.schema == SCHEMA, "Unsupported component pack manifest");
        let mut packs = BTreeMap::new();
        for pack in file.packs {
            ensure!(
                pack.computed_digest()? == pack.digest,
                "Component pack {} has a digest that is not the digest of its list",
                pack.id
            );
            let id = pack.id.clone();
            ensure!(
                packs.insert(id.clone(), pack).is_none(),
                "Component pack {id} is listed twice"
            );
        }
        ensure!(
            packs.contains_key(SCENES),
            "The manifest lists no baked scenes"
        );
        Ok(Self { packs })
    }

    /// The SHA-256 of the list of the baked scenes (`assets.json`).
    pub fn scenes_sha256(&self) -> &str {
        &self.packs[SCENES].files[0].sha256
    }

    /// The pack that a layout names. Any other id or digest is refused.
    pub fn resolve(&self, reference: &PackRef, kind: PackKind) -> Result<&Pack> {
        let Some(pack) = self.packs.get(&reference.id) else {
            bail!(
                "Component pack {} is not in the pinned manifest",
                reference.id
            );
        };
        ensure!(
            pack.digest == reference.digest,
            "Component pack {} has another digest in the pinned manifest",
            reference.id
        );
        ensure!(
            pack.kind == kind,
            "Component pack {} is no {kind:?} pack",
            reference.id
        );
        Ok(pack)
    }

    /// Every file of the composition packs, for the load-time check.
    pub fn component_files(&self) -> impl Iterator<Item = &PackFile> {
        self.packs
            .values()
            .filter(|pack| pack.kind != PackKind::Scenes)
            .flat_map(|pack| &pack.files)
    }
}
