#![deny(unsafe_code)]

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Station {
    ColdRack,
    Oven,
    CoolingRack,
}

impl Station {
    pub fn shelves(self) -> u8 {
        match self {
            Station::ColdRack | Station::CoolingRack => 12,
            Station::Oven => 4,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Place {
    pub station: Station,
    pub shelf: u8,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum CobotTask {
    MoveMouldGroup {
        mould_group: u8,
        from: Place,
        to: Place,
    },
    Bake {
        program_seconds: u32,
        temperature_c: u32,
    },
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TaskState {
    Accepted,
    Running,
    Completed,
    Rejected,
    Indeterminate,
}

impl TaskState {
    pub fn is_open(self) -> bool {
        matches!(self, TaskState::Accepted | TaskState::Running)
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ControllerTaskState {
    Accepted,
    Running,
    Completed,
    Rejected,
    Indeterminate,
    Unknown,
}

impl ControllerTaskState {
    pub fn known(self) -> Option<TaskState> {
        match self {
            ControllerTaskState::Accepted => Some(TaskState::Accepted),
            ControllerTaskState::Running => Some(TaskState::Running),
            ControllerTaskState::Completed => Some(TaskState::Completed),
            ControllerTaskState::Rejected => Some(TaskState::Rejected),
            ControllerTaskState::Indeterminate => Some(TaskState::Indeterminate),
            ControllerTaskState::Unknown => None,
        }
    }
}

impl From<TaskState> for ControllerTaskState {
    fn from(state: TaskState) -> Self {
        match state {
            TaskState::Accepted => ControllerTaskState::Accepted,
            TaskState::Running => ControllerTaskState::Running,
            TaskState::Completed => ControllerTaskState::Completed,
            TaskState::Rejected => ControllerTaskState::Rejected,
            TaskState::Indeterminate => ControllerTaskState::Indeterminate,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CarrierAt {
    Source,
    Tool,
    Destination,
    Unknown,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RunState {
    Idle,
    Busy,
    Paused,
    Stopped,
    Estop,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ControlOp {
    Pause,
    Resume,
    Stop,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ControlOutcome {
    Done,
    Refused,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ObservedState {
    Started,
    Completed,
    Failed,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FaultCode {
    Estop,
    ArmStop,
    GripLost,
    DoorBlocked,
    DoorConflict,
}

impl FaultCode {
    pub fn code(self) -> &'static str {
        match self {
            FaultCode::Estop => "ESTOP",
            FaultCode::ArmStop => "ARM_STOP",
            FaultCode::GripLost => "GRIP_LOST",
            FaultCode::DoorBlocked => "DOOR_BLOCKED",
            FaultCode::DoorConflict => "DOOR_CONFLICT",
        }
    }

    pub fn text(self) -> &'static str {
        match self {
            FaultCode::Estop => "The local emergency stop is pressed.",
            FaultCode::ArmStop => "The arm stopped. A person must check it.",
            FaultCode::GripLost => "The gripper lost the mould group.",
            FaultCode::DoorBlocked => "The oven door blocks the arm.",
            FaultCode::DoorConflict => "Two arms are inside the oven door at the same time.",
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Capability {
    pub id: String,
    pub label: String,
    pub revision: u32,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ControllerDevice {
    pub source_key: String,
    pub kind: String,
    pub model: String,
    pub serial: Option<String>,
    pub firmware: Option<String>,
    pub capabilities: Vec<Capability>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(
    tag = "op",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum DeviceOp {
    Hello,
    Submit { task_id: String, task: CobotTask },
    Status { task_id: String },
    Pause,
    Resume,
    Stop,
}

impl DeviceOp {
    pub fn name(&self) -> &'static str {
        match self {
            DeviceOp::Hello => "hello",
            DeviceOp::Submit { .. } => "submit",
            DeviceOp::Status { .. } => "status",
            DeviceOp::Pause => "pause",
            DeviceOp::Resume => "resume",
            DeviceOp::Stop => "stop",
        }
    }
}

impl From<ControlOp> for DeviceOp {
    fn from(op: ControlOp) -> Self {
        match op {
            ControlOp::Pause => DeviceOp::Pause,
            ControlOp::Resume => DeviceOp::Resume,
            ControlOp::Stop => DeviceOp::Stop,
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(
    tag = "event",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ControllerEvent {
    Hello {
        device: ControllerDevice,
        state: RunState,
        sequence: u64,
        clock_ms: u64,
    },
    Task {
        task_id: String,
        state: ControllerTaskState,
        progress: Option<f64>,
        phase: Option<String>,
        carrier_at: Option<CarrierAt>,
        reason: Option<String>,
        observed_seconds: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        receipt_digest: Option<String>,
        sequence: u64,
        clock_ms: u64,
    },
    Control {
        op: ControlOp,
        outcome: ControlOutcome,
        sequence: u64,
        clock_ms: u64,
    },
    Clock {
        state: RunState,
        sequence: u64,
        clock_ms: u64,
    },
    Fault {
        code: String,
        text: String,
        sequence: u64,
        clock_ms: u64,
    },
    FaultCleared {
        code: String,
        sequence: u64,
        clock_ms: u64,
    },
    Observed {
        move_id: String,
        task: CobotTask,
        state: ObservedState,
        carrier_at: Option<CarrierAt>,
        reason: Option<String>,
        sequence: u64,
        clock_ms: u64,
    },
}

impl ControllerEvent {
    pub fn stamp(&self) -> (u64, u64) {
        match self {
            ControllerEvent::Hello {
                sequence, clock_ms, ..
            }
            | ControllerEvent::Task {
                sequence, clock_ms, ..
            }
            | ControllerEvent::Control {
                sequence, clock_ms, ..
            }
            | ControllerEvent::Clock {
                sequence, clock_ms, ..
            }
            | ControllerEvent::Fault {
                sequence, clock_ms, ..
            }
            | ControllerEvent::FaultCleared {
                sequence, clock_ms, ..
            }
            | ControllerEvent::Observed {
                sequence, clock_ms, ..
            } => (*sequence, *clock_ms),
        }
    }
}
