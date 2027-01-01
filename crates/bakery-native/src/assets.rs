use crate::{
    appliance_descriptors::ApplianceRegistry,
    artifact::{BakeryTask, Case, Layout, Request, digest, read_json},
    native::Engine,
    packs::Manifest,
    robot::{Robot, RobotRegistry, RobotSpec},
};
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fmt, fs,
    path::{Path, PathBuf},
};

const DIRECTORY: &str = "assets/bakery-mujoco/fr10-workcell/native";

#[derive(Clone, Copy)]
pub enum TrayHeat {
    Ambient,
    Uniform,
    Uneven,
    WarpedTab,
    BentTab,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, clap::ValueEnum)]
#[serde(rename_all = "kebab-case")]
pub enum Cell {
    Separate,
    Combined,
    BlockedRack,
    UnreachableRack,
    PanStaging,
    SpannerOven,
    SpannerOvenCombined,
    SpannerBlockedRack,
    SpannerUnreachableRack,
    SpannerOvenDoor,
}

impl Cell {
    fn stem(self) -> &'static str {
        match self {
            Self::Separate => "separate",
            Self::Combined => "combined",
            Self::BlockedRack => "combined-blocked-rack",
            Self::UnreachableRack => "combined-unreachable-rack",
            Self::PanStaging => "pan-staging",
            Self::SpannerOven => "spanner-oven",
            Self::SpannerOvenCombined => "spanner-oven-combined",
            Self::SpannerBlockedRack => "spanner-oven-blocked-rack",
            Self::SpannerUnreachableRack => "spanner-oven-unreachable-rack",
            Self::SpannerOvenDoor => "spanner-oven-door",
        }
    }

    pub fn is_spanner(self) -> bool {
        matches!(
            self,
            Self::SpannerOven
                | Self::SpannerOvenCombined
                | Self::SpannerBlockedRack
                | Self::SpannerUnreachableRack
                | Self::SpannerOvenDoor
        )
    }

    pub fn has_oven(self, task: BakeryTask) -> bool {
        match self {
            Self::Separate => matches!(task, BakeryTask::Oven | BakeryTask::Unload),
            Self::PanStaging => false,
            Self::Combined
            | Self::BlockedRack
            | Self::UnreachableRack
            | Self::SpannerOven
            | Self::SpannerOvenCombined
            | Self::SpannerBlockedRack
            | Self::SpannerUnreachableRack
            | Self::SpannerOvenDoor => true,
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Fixture {
    Rack,
    OvenAndRack {
        pose: [f64; 7],
        #[serde(rename = "doorAngle")]
        door_angle: f64,
        #[serde(rename = "glbSha256")]
        glb_sha256: String,
    },
    MaruzenOven {
        pose: [f64; 7],
        #[serde(rename = "doorAngle")]
        door_angle: f64,
        #[serde(rename = "glbSha256")]
        glb_sha256: String,
    },
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Geometry {
    pub name: String,
    pub body: String,
    pub shape: String,
    pub size: [f64; 3],
    pub pose: [f64; 7],
    pub rgba: [f64; 4],
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Setup {
    pub initial_state: Vec<f64>,
    pub robot_base: [f64; 7],
    pub fixture: Fixture,
    pub geometry: Vec<Geometry>,
}

/// A model file that is not present. In the browser, the worker mounts the
/// model pack that holds it and sends the refused command again; the
/// command changed nothing (Refactor 16, step 11).
#[derive(Debug)]
pub struct Missing(pub String);

impl fmt::Display for Missing {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "Missing model file: {}", self.0)
    }
}

impl std::error::Error for Missing {}

/// Refuses a file that is not present, with its path below the asset root.
pub fn require(path: &Path) -> Result<()> {
    if path.exists() {
        return Ok(());
    }
    let path = path.to_string_lossy();
    Err(Missing(path.trim_start_matches('/').to_string()).into())
}

/// The missing model file behind an error, if a missing file caused it.
pub fn missing(error: &anyhow::Error) -> Option<&str> {
    error
        .chain()
        .find_map(|cause| cause.downcast_ref::<Missing>())
        .map(|missing| missing.0.as_str())
}

pub struct Assets {
    root: PathBuf,
    manifest_hash: String,
    manifest_files: BTreeMap<String, String>,
    robots: RobotRegistry,
    appliances: ApplianceRegistry,
}

impl Assets {
    pub(crate) fn root(&self) -> &Path {
        &self.root
    }

    pub fn robots(&self) -> &RobotRegistry {
        &self.robots
    }

    pub fn robot_spec(&self, robot: &Robot) -> Result<&RobotSpec> {
        self.robots.get(robot)
    }

    pub fn appliances(&self) -> &ApplianceRegistry {
        &self.appliances
    }

    pub fn manifest_file(&self, path: &str) -> Option<&str> {
        self.manifest_files.get(path).map(String::as_str)
    }

    pub fn load(root: &Path) -> Result<Self> {
        let manifest = root.join(DIRECTORY).join("assets.json");
        let bytes = fs::read(&manifest)?;
        // The pinned manifest of the component packs names the list of the
        // baked scenes by its SHA-256 (D18).
        let packs = Manifest::pinned()?;
        ensure!(
            digest(&bytes) == packs.scenes_sha256(),
            "Asset build differs from this runner"
        );
        let files: BTreeMap<String, String> = read_json(&manifest)?;
        // The browser worker checks the SHA-256 of each model pack once,
        // before it mounts the pack, and the bundle names each pack by its
        // digest. The module does not hash the files a second time, and it
        // holds only the packs that its jobs needed so far.
        #[cfg(not(target_os = "emscripten"))]
        {
            for (path, expected) in &files {
                ensure!(
                    digest(&fs::read(root.join(path))?) == *expected,
                    "Asset changed: {path}"
                );
            }
            // A component file that the baked scenes also use has one
            // SHA-256. Any other component file is checked here when it is
            // present; a composition checks each model file again when it
            // reads it.
            for file in packs.component_files() {
                match files.get(&file.path) {
                    Some(listed) => ensure!(
                        *listed == file.sha256,
                        "Component file differs from the baked scenes: {}",
                        file.path
                    ),
                    None => {
                        let full = root.join(&file.path);
                        ensure!(
                            !full.exists() || digest(&fs::read(&full)?) == file.sha256,
                            "Component file changed: {}",
                            file.path
                        );
                    }
                }
            }
        }
        let robots = RobotRegistry::load(root, &files)?;
        let appliances = ApplianceRegistry::load(root, &files)?;
        Ok(Self {
            root: root.to_path_buf(),
            manifest_hash: digest(&bytes),
            manifest_files: files,
            robots,
            appliances,
        })
    }

    fn workcell_manifest(
        &self,
        folder: &str,
        expected_manifest_hash: &str,
        hash_prefix: &str,
        label: &str,
    ) -> Result<(PathBuf, PathBuf, String)> {
        let dir = self.root.join(folder);
        let manifest = dir.join("manifest.json");
        let model = dir.join("native.xml");
        let setup = dir.join("setup.json");
        require(&manifest)?;
        require(&setup)?;
        require(&model)?;
        let bytes = fs::read(&manifest)?;
        ensure!(
            digest(&bytes) == expected_manifest_hash,
            "{label} asset build differs from this runner"
        );
        let files: BTreeMap<String, String> = read_json(&manifest)?;
        for (path, expected) in &files {
            if path.ends_with(".glb") {
                continue;
            }
            let full = self.root.join(path);
            require(&full)?;
            #[cfg(not(target_os = "emscripten"))]
            ensure!(
                digest(&fs::read(&full)?) == *expected,
                "{label} asset changed: {path}"
            );
            #[cfg(target_os = "emscripten")]
            let _ = expected;
        }
        let hash = digest(format!("{hash_prefix}:{}", digest(&bytes)).as_bytes());
        Ok((model, setup, hash))
    }

    /// The ceiling gantry workcell's compiled model, its setup and its identity.
    pub fn gantry(&self) -> Result<(PathBuf, PathBuf, String)> {
        self.workcell_manifest(
            "assets/bakery-mujoco/gantry-workcell",
            env!("BAKERY_GANTRY_ASSETS_HASH"),
            "gantry-v1",
            "Ceiling gantry",
        )
    }

    /// The coupled two-arm FR10 + MBCO-4ME workcell's model, setup and identity.
    pub fn two_arm(&self) -> Result<(PathBuf, PathBuf, String)> {
        self.workcell_manifest(
            "assets/bakery-mujoco/two-arm-workcell",
            env!("BAKERY_TWO_ARM_ASSETS_HASH"),
            "two-arm-v1",
            "Coupled two-arm",
        )
    }

    pub fn overhead(&self, heat: TrayHeat) -> Result<(PathBuf, PathBuf, String)> {
        let (file, identity) = match heat {
            TrayHeat::Ambient => ("native.xml", "overhead-v1"),
            TrayHeat::Uniform => ("hot.xml", "overhead-hot-v1"),
            TrayHeat::Uneven => ("uneven.xml", "overhead-uneven-v1"),
            TrayHeat::WarpedTab => ("warped-tab.xml", "overhead-warped-tab-v1"),
            TrayHeat::BentTab => ("bent-tab.xml", "overhead-bent-tab-v1"),
        };
        let (model, setup, hash) = self.workcell_manifest(
            "assets/bakery-mujoco/overhead-workcell",
            env!("BAKERY_OVERHEAD_ASSETS_HASH"),
            identity,
            "Overhead exchange",
        )?;
        Ok((model.with_file_name(file), setup, hash))
    }

    /// The loose-tin spanner-oven fixture's base XML, setup and identity.
    pub fn loose_tin(
        &self,
        robot: &Robot,
        regime: crate::native::TinRegime,
        tin_friction: f64,
        speed_scale: f64,
    ) -> Result<(PathBuf, PathBuf, String)> {
        let spec = self.robot_spec(robot)?;
        ensure!(
            spec.descriptor.spanner_supported,
            "Loose-tin study requires a spanner-supported robot (FR10, UR5e or CRX-10iA/L)"
        );
        let stem = self
            .root
            .join(DIRECTORY)
            .join(robot.slug())
            .join("spanner-oven-nominal");
        let xml = stem.with_extension("xml");
        let setup = stem.with_extension("json");
        require(&xml)?;
        require(&setup)?;
        let regime_tag = match regime {
            crate::native::TinRegime::Financier => "financier",
            crate::native::TinRegime::TallMould => "tall-mould",
        };
        let hash = digest(
            format!(
                "loose-tin-v1:{}:{regime_tag}:{tin_friction:.3}:{speed_scale:.2}:{}",
                robot.slug(),
                self.manifest_hash
            )
            .as_bytes(),
        );
        Ok((xml, setup, hash))
    }

    /// The pour-over station's compiled model, its setup and its identity for
    /// any robot with `pourSupported` in `robots.json`.
    pub fn pour_over(&self, robot: &Robot) -> Result<(PathBuf, PathBuf, String)> {
        let spec = self.robot_spec(robot)?;
        ensure!(
            spec.descriptor.pour_over_supported,
            "Robot {} does not have a pour-over station fixture",
            robot.slug()
        );
        let stem = self
            .root
            .join(DIRECTORY)
            .join(robot.slug())
            .join("pour-over-station");
        Ok((
            stem.with_extension("xml"),
            stem.with_extension("json"),
            digest(format!("pour-over-v1:{}:{}", robot.slug(), self.manifest_hash).as_bytes()),
        ))
    }

    pub fn robot_glb_sha256(&self, robot: &Robot) -> Result<&str> {
        Ok(self.robot_spec(robot)?.glb_sha256.as_str())
    }

    pub fn model_hash(&self, robot: &Robot, cell: Cell) -> String {
        digest(
            format!(
                "robot-v1:{}:{}:{}",
                robot.slug(),
                cell.stem(),
                self.manifest_hash
            )
            .as_bytes(),
        )
    }

    pub fn layout_hash(&self, robot: &Robot, cell: Cell, layout: Layout) -> Result<String> {
        let _ = self.robot_spec(robot)?;
        match layout {
            Layout::Fixed => Ok(self.model_hash(robot, cell)),
            Layout::RackTranslation { x_mm, y_mm } => {
                ensure!(
                    matches!(
                        cell,
                        Cell::Separate | Cell::Combined | Cell::SpannerOvenCombined
                    ),
                    "Rack placement requires a standalone or combined nominal fixture"
                );
                ensure!(
                    Layout::rack(x_mm, y_mm)? == layout,
                    "Noncanonical rack placement"
                );
                Ok(digest(
                    format!(
                        "rack-layout-v1:mujoco-4.0.0:{}:{x_mm}:{y_mm}",
                        self.model_hash(robot, cell)
                    )
                    .as_bytes(),
                ))
            }
        }
    }

    fn cell(&self, request: &Request) -> Result<Cell> {
        if request.layout != Layout::Fixed {
            for cell in [Cell::Separate, Cell::Combined, Cell::SpannerOvenCombined] {
                if request.model_hash == self.layout_hash(&request.robot, cell, request.layout)? {
                    return Ok(cell);
                }
            }
            anyhow::bail!("Request layout/model identity differs");
        }
        for cell in [
            Cell::Separate,
            Cell::Combined,
            Cell::BlockedRack,
            Cell::UnreachableRack,
            Cell::PanStaging,
            Cell::SpannerOven,
            Cell::SpannerOvenCombined,
            Cell::SpannerBlockedRack,
            Cell::SpannerUnreachableRack,
            Cell::SpannerOvenDoor,
        ] {
            if request.model_hash == self.model_hash(&request.robot, cell) {
                return Ok(cell);
            }
        }
        anyhow::bail!("Request model hash differs from verified fixtures")
    }

    pub fn is_combined(&self, request: &Request) -> bool {
        matches!(
            self.cell(request),
            Ok(Cell::Combined
                | Cell::BlockedRack
                | Cell::UnreachableRack
                | Cell::SpannerOvenCombined
                | Cell::SpannerBlockedRack
                | Cell::SpannerUnreachableRack)
        )
    }

    pub fn validate_request(&self, request: &Request) -> Result<Cell> {
        let spec = self.robot_spec(&request.robot)?;
        let cell = self.cell(request)?;
        request.validate(&self.layout_hash(&request.robot, cell, request.layout)?)?;
        if request.layout != Layout::Fixed && cell == Cell::Separate {
            ensure!(
                request.bakery_task_id == BakeryTask::Rack,
                "Layout experiments on the standalone fixture require a rack transfer"
            );
        }
        if let Some(shelf) = request.oven_shelf {
            ensure!(
                cell.has_oven(request.bakery_task_id),
                "Oven shelf selection requires an oven fixture"
            );
            if cell.is_spanner() {
                ensure!(
                    (1..=4).contains(&shelf),
                    "MBCO-4ME spanner oven supports shelves 1–4"
                );
            } else {
                ensure!(
                    (1..=5).contains(&shelf),
                    "MBCO-5E oven supports shelves 1–5"
                );
            }
        }
        if cell == Cell::PanStaging {
            ensure!(
                spec.descriptor.pan_staging_supported
                    && request.bakery_task_id == BakeryTask::Rack
                    && request.ingredients.mass_kg == 0.
                    && request.ingredients.forward_mm == 0
                    && request.ingredients.lateral_mm == 0,
                "Pan staging requires a supported robot empty-pan carrier fixture"
            );
        }
        if cell == Cell::SpannerOven {
            ensure!(
                spec.descriptor.spanner_supported
                    && matches!(
                        request.bakery_task_id,
                        BakeryTask::Oven | BakeryTask::Unload
                    )
                    && matches!(
                        request.case,
                        Case::Nominal | Case::Slip | Case::ClosedDoor | Case::Blocked
                    ),
                "Spanner oven requires an MBCO-4ME spanner-gripper fixture (FR10, UR5e or CRX-10iA/L)"
            );
        }
        if matches!(
            cell,
            Cell::SpannerOvenCombined | Cell::SpannerBlockedRack | Cell::SpannerUnreachableRack
        ) {
            ensure!(
                spec.descriptor.spanner_supported
                    && matches!(request.case, Case::Nominal | Case::Slip),
                "Combined spanner oven requires FR10, UR5e or CRX-10iA/L with nominal or slip case"
            );
        }
        if cell == Cell::SpannerOvenDoor {
            ensure!(
                spec.descriptor.spanner_door_supported
                    && matches!(
                        request.bakery_task_id,
                        BakeryTask::Oven | BakeryTask::Unload
                    )
                    && request.case == Case::Nominal,
                "Spanner oven door requires an MBCO-4ME articulated-door fixture"
            );
        }
        ensure!(
            !matches!(
                cell,
                Cell::BlockedRack
                    | Cell::UnreachableRack
                    | Cell::SpannerBlockedRack
                    | Cell::SpannerUnreachableRack
            ) || matches!(request.case, Case::Nominal | Case::Slip),
            "Rack fault fixtures require nominal loading"
        );
        Ok(cell)
    }

    fn input_path(&self, request: &Request) -> Result<PathBuf> {
        let cell = self.validate_request(request)?;
        let task = match request.bakery_task_id {
            BakeryTask::Rack => "table-to-rack",
            BakeryTask::Oven | BakeryTask::Unload => "table-to-oven",
        };
        let case = match request.case {
            Case::Nominal | Case::Slip => "nominal",
            Case::Blocked => "blocked",
            Case::Unreachable => "unreachable",
            Case::ClosedDoor => "closed-door",
        };
        let task = if cell == Cell::Separate {
            task
        } else {
            cell.stem()
        };
        Ok(self
            .root
            .join(DIRECTORY)
            .join(request.robot.slug())
            .join(format!("{task}-{case}")))
    }

    pub fn setup(&self, request: &Request) -> Result<Setup> {
        let mut setup: Setup = read_json(&self.input_path(request)?.with_extension("json"))?;
        let offset = request.layout.offset();
        if request.ingredients.mass_kg == 0. {
            setup
                .geometry
                .retain(|geometry| geometry.name != "cold_contents");
        }
        for geometry in &mut setup.geometry {
            if geometry.name == "cold_contents" {
                geometry.pose[0] = -f64::from(request.ingredients.lateral_mm) / 1000.;
                geometry.pose[1] = f64::from(request.ingredients.forward_mm) / 1000.;
            }
            if geometry.body == "world" && geometry.name.starts_with("rack_") {
                geometry.pose[0] += offset[0];
                geometry.pose[1] += offset[1];
            }
        }
        Ok(setup)
    }

    /// The request's fixture compiled for a persistent cell. Its bodies start
    /// where the model places them; the cell sets its own initial state.
    pub fn open_persistent(&self, request: &Request) -> Result<Engine> {
        let path = self.input_path(request)?;
        let robot = self.robot_spec(&request.robot)?;
        let mut engine = Engine::load_persistent(
            &path.with_extension("xml"),
            request.layout,
            robot,
            request.ingredients,
            request.oven_shelf,
        )?;
        engine.configure_clamp(request.clamp_force_n);
        engine.set_timestep(request.timestep);
        Ok(engine)
    }

    pub fn open(&self, request: &Request) -> Result<(Engine, Setup)> {
        let path = self.input_path(request)?;
        let setup = self.setup(request)?;
        let robot = self.robot_spec(&request.robot)?;
        let mut engine = Engine::load(
            &path.with_extension("xml"),
            request.layout,
            robot,
            request.ingredients,
            request.oven_shelf,
        )?;
        engine.configure_clamp(request.clamp_force_n);
        engine.set_timestep(request.timestep);
        engine.restore(&setup.initial_state)?;
        Ok((engine, setup))
    }
}
