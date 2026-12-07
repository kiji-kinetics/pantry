//! Plan 24 governed receipts for simulated cobot dispatch and gauntlet runs.
//!
//! Shared between `cobot-controller` and `bakery-gauntlet`. Each terminal task
//! or gauntlet execution seals a canonical sorted-key JSON SHA-256 digest and
//! links it to the previous receipt emitted by the same `source_key`, forming a
//! tamper-evident per-device hash chain.
//!
//! Simulated controllers and gauntlet runs have zero physical dispatch
//! authority (`policyAuthority.physicalAuthority = false`).

use std::collections::BTreeMap;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::Path;

use cobot_protocol::CarrierAt;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

pub const RECEIPT_SCHEMA_VERSION: u32 = 1;
pub const RECEIPT_KIND: &str = "plan24.cobot_governed_receipt.v1";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ReceiptOutcome {
    Completed,
    Rejected,
    Indeterminate,
    Aborted,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PhysicsEvidence {
    pub physics_case: Option<String>,
    pub physics_digest: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gauntlet_tier: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub controller_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub safety_violations: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub safe_pass: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub door_actuation_seconds: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tray_temp_c: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub oven_chamber_c: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hot_tray: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coupled_min_clearance_mm: Option<f64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PolicyAuthority {
    /// True for governed dispatch requests; false for shadow-mode scripted moves.
    pub dispatch_authorized: bool,
    /// Always false for simulated controllers and offline gauntlet verification.
    pub physical_authority: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub policy_ref: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GovernedReceipt {
    pub schema_version: u32,
    pub kind: String,
    pub receipt_id: String,
    pub task_id: String,
    pub source_key: String,
    pub task: Value,
    pub outcome: ReceiptOutcome,
    pub carrier_at: Option<CarrierAt>,
    pub reason: Option<String>,
    pub observed_seconds: Option<f64>,
    pub sequence: u64,
    pub clock_ms: u64,
    pub physics_evidence: PhysicsEvidence,
    pub policy_authority: PolicyAuthority,
    /// Digest of the previous receipt emitted by this `source_key`.
    pub predecessor_digest: Option<String>,
    /// Lowercase hex SHA-256 over the canonical sorted-key JSON of this receipt
    /// with `digest` omitted.
    pub digest: String,
}

/// Recursively sorts every JSON object key so hashing is deterministic across
/// serializers and languages.
fn canonicalize_value(value: &Value) -> Value {
    match value {
        Value::Object(map) => {
            let sorted: BTreeMap<String, Value> = map
                .iter()
                .map(|(key, val)| (key.clone(), canonicalize_value(val)))
                .collect();
            let mut out = Map::with_capacity(sorted.len());
            for (key, val) in sorted {
                out.insert(key, val);
            }
            Value::Object(out)
        }
        Value::Array(items) => Value::Array(items.iter().map(canonicalize_value).collect()),
        _ => value.clone(),
    }
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

impl GovernedReceipt {
    /// Computes the canonical SHA-256 digest of this receipt (with `digest` omitted).
    pub fn compute_digest(&self) -> Result<String, String> {
        let mut value =
            serde_json::to_value(self).map_err(|err| format!("serialize receipt: {err}"))?;
        let Some(object) = value.as_object_mut() else {
            return Err("receipt did not serialize to a JSON object".into());
        };
        object.remove("digest");
        let canonical = canonicalize_value(&value);
        let bytes = serde_json::to_vec(&canonical)
            .map_err(|err| format!("serialize canonical receipt: {err}"))?;
        Ok(sha256_hex(&bytes))
    }

    /// Computes and writes `self.digest`, returning the 64-char lowercase hex hash.
    pub fn seal(&mut self) -> Result<String, String> {
        self.schema_version = RECEIPT_SCHEMA_VERSION;
        self.kind = RECEIPT_KIND.to_owned();
        let digest = self.compute_digest()?;
        self.digest = digest.clone();
        Ok(digest)
    }

    /// Verifies schema metadata and recomputes the canonical SHA-256 digest.
    #[allow(dead_code)]
    pub fn verify(&self) -> Result<(), String> {
        if self.schema_version != RECEIPT_SCHEMA_VERSION {
            return Err(format!(
                "unsupported receipt schemaVersion {}",
                self.schema_version
            ));
        }
        if self.kind != RECEIPT_KIND {
            return Err(format!("unexpected receipt kind {}", self.kind));
        }
        if self.digest.len() != 64 || !self.digest.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(format!("invalid receipt digest {}", self.digest));
        }
        let expected = self.compute_digest()?;
        if self.digest != expected {
            return Err(format!(
                "receipt {} digest mismatch: stored {}, computed {}",
                self.receipt_id, self.digest, expected
            ));
        }
        Ok(())
    }
}

/// Verifies every receipt digest and checks per-device hash-chain linkage and
/// monotonic device sequence ordering.
#[allow(dead_code)]
pub fn verify_chain(receipts: &[GovernedReceipt]) -> Result<(), String> {
    let mut head_by_device: BTreeMap<&str, (&str, u64)> = BTreeMap::new();
    for receipt in receipts {
        receipt.verify()?;
        match head_by_device.get(receipt.source_key.as_str()) {
            None => {
                if receipt.predecessor_digest.is_some() {
                    return Err(format!(
                        "first receipt {} for {} has non-empty predecessorDigest",
                        receipt.receipt_id, receipt.source_key
                    ));
                }
            }
            Some((prev_digest, prev_seq)) => {
                if receipt.predecessor_digest.as_deref() != Some(*prev_digest) {
                    return Err(format!(
                        "broken receipt chain on {} at {}: expected predecessor {}, got {:?}",
                        receipt.source_key,
                        receipt.receipt_id,
                        prev_digest,
                        receipt.predecessor_digest
                    ));
                }
                if receipt.sequence < *prev_seq {
                    return Err(format!(
                        "non-monotonic receipt sequence on {} at {}: {} < {}",
                        receipt.source_key, receipt.receipt_id, receipt.sequence, prev_seq
                    ));
                }
            }
        }
        head_by_device.insert(
            receipt.source_key.as_str(),
            (receipt.digest.as_str(), receipt.sequence),
        );
    }
    Ok(())
}

/// Appends one sealed receipt as a compact JSON line.
#[allow(dead_code)]
pub fn append_jsonl(path: &Path, receipt: &GovernedReceipt) -> std::io::Result<()> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }
    let line = serde_json::to_string(receipt)
        .map_err(|err| std::io::Error::new(std::io::ErrorKind::InvalidData, err))?;
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    writeln!(file, "{line}")?;
    file.flush()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample_receipt(
        receipt_id: &str,
        source_key: &str,
        sequence: u64,
        predecessor: Option<String>,
        task: Value,
    ) -> GovernedReceipt {
        let mut r = GovernedReceipt {
            schema_version: RECEIPT_SCHEMA_VERSION,
            kind: RECEIPT_KIND.to_owned(),
            receipt_id: receipt_id.to_owned(),
            task_id: format!("task-{sequence}"),
            source_key: source_key.to_owned(),
            task,
            outcome: ReceiptOutcome::Completed,
            carrier_at: Some(CarrierAt::Destination),
            reason: None,
            observed_seconds: Some(12.345),
            sequence,
            clock_ms: sequence * 1000,
            physics_evidence: PhysicsEvidence {
                physics_case: Some("load".to_owned()),
                physics_digest: Some("abc123".to_owned()),
                gauntlet_tier: None,
                controller_mode: Some("cobot-controller".to_owned()),
                safety_violations: None,
                safe_pass: None,
                door_actuation_seconds: None,
                tray_temp_c: None,
                oven_chamber_c: None,
                hot_tray: None,
                coupled_min_clearance_mm: None,
            },
            policy_authority: PolicyAuthority {
                dispatch_authorized: true,
                physical_authority: false,
                policy_ref: Some("plan24.simulated".to_owned()),
            },
            predecessor_digest: predecessor,
            digest: String::new(),
        };
        r.seal().expect("seal receipt");
        r
    }

    #[test]
    fn canonical_digest_is_key_order_independent_and_tamper_evident() {
        let mut a = Map::new();
        a.insert("b".into(), json!(2));
        a.insert("a".into(), json!(1));
        let mut b = Map::new();
        b.insert("a".into(), json!(1));
        b.insert("b".into(), json!(2));

        let r1 = sample_receipt("rcpt-1", "cobot-1", 1, None, Value::Object(a));
        let r2 = sample_receipt("rcpt-1", "cobot-1", 1, None, Value::Object(b));
        assert_eq!(r1.digest, r2.digest);
        assert_eq!(r1.digest.len(), 64);
        assert!(r1.verify().is_ok());

        let mut tampered = r1.clone();
        tampered.outcome = ReceiptOutcome::Indeterminate;
        assert!(tampered.verify().is_err());
    }

    #[test]
    fn chain_verification_catches_tampering_reordering_and_gaps() {
        let r1 = sample_receipt("rcpt-1", "cobot-1", 3, None, json!({"op": "load"}));
        let r2 = sample_receipt("rcpt-2", "oven-1", 2, None, json!({"op": "bake"}));
        let r3 = sample_receipt(
            "rcpt-3",
            "cobot-1",
            8,
            Some(r1.digest.clone()),
            json!({"op": "unload"}),
        );

        assert!(verify_chain(&[r1.clone(), r2.clone(), r3.clone()]).is_ok());
        // Dropping r1 leaves r3 with a dangling predecessor.
        assert!(verify_chain(&[r2.clone(), r3.clone()]).is_err());
        // Reordering r3 before r1 breaks the chain.
        assert!(verify_chain(&[r3.clone(), r1.clone()]).is_err());
        // Reusing a lower sequence on the same device fails monotonicity.
        let mut bad_seq = sample_receipt(
            "rcpt-4",
            "cobot-1",
            2,
            Some(r3.digest.clone()),
            json!({"op": "load"}),
        );
        bad_seq.seal().unwrap();
        assert!(verify_chain(&[r1, r2, r3, bad_seq]).is_err());
    }

    #[test]
    fn controller_event_task_receipt_digest_is_optional_and_backwards_compatible() {
        use cobot_protocol::{ControllerEvent, ControllerTaskState};

        let legacy = r#"{"event":"task","taskId":"t-1","state":"running","progress":0.5,"phase":"approach","carrierAt":"source","reason":null,"observedSeconds":null,"sequence":2,"clockMs":400}"#;
        let parsed: ControllerEvent = serde_json::from_str(legacy).expect("parse legacy event");
        match &parsed {
            ControllerEvent::Task { receipt_digest, .. } => assert_eq!(receipt_digest, &None),
            other => panic!("unexpected event {other:?}"),
        }
        let reserialized = serde_json::to_string(&parsed).expect("serialize legacy event");
        assert!(!reserialized.contains("receiptDigest"));

        let with_digest = ControllerEvent::Task {
            task_id: "t-1".into(),
            state: ControllerTaskState::Completed,
            progress: Some(1.0),
            phase: None,
            carrier_at: Some(CarrierAt::Destination),
            reason: None,
            observed_seconds: Some(10.5),
            receipt_digest: Some("a".repeat(64)),
            sequence: 3,
            clock_ms: 10900,
        };
        let encoded = serde_json::to_string(&with_digest).expect("serialize digest event");
        assert!(encoded.contains("\"receiptDigest\""));
        let roundtrip: ControllerEvent = serde_json::from_str(&encoded).expect("roundtrip");
        assert_eq!(roundtrip, with_digest);
    }
}
