//! Simulated LAN payment terminal adapter (`gmo_stera`, Plan 90 Phase 4A).
//!
//! Persists every in-flight terminal attempt in a local JSON journal before
//! answering so that a socket drop or gateway restart recovers the exact
//! terminal result on `terminal_inquire` without ever double-charging.
//! Physical `stera terminal` LAN POS-link (CCT) framing waits for Phase 4B
//! after GMO Financial Gate delivers the official specification.

use std::collections::BTreeMap;
#[cfg(test)]
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{journal, str_field};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SimulatedTerminalRule {
    /// Optional payment attempt id prefix; matches any attempt when omitted.
    #[serde(default)]
    pub match_attempt_prefix: Option<String>,
    /// Optional payment method filter ("card", "felica", "qr_code").
    #[serde(default)]
    pub payment_method: Option<String>,
    pub outcome: SimulatedOutcome,
    #[serde(default)]
    pub tender_brand: Option<String>,
    #[serde(default)]
    pub reason_code: Option<String>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SimulatedOutcome {
    Captured,
    Declined,
    Cancelled,
    Indeterminate,
    DropThenRecover,
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum TerminalOutcome {
    Captured {
        provider_payment_reference: String,
        tender_brand: String,
        provider_refundable: bool,
    },
    Declined {
        reason_code: String,
    },
    Cancelled {
        reason_code: String,
    },
    Indeterminate {
        reason_code: String,
    },
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct OutcomeFields {
    outcome: OutcomeName,
    provider_payment_reference: Option<String>,
    tender_brand: Option<String>,
    provider_refundable: Option<bool>,
    reason_code: Option<String>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum OutcomeName {
    Captured,
    Declined,
    Cancelled,
    Indeterminate,
}

impl From<TerminalOutcome> for OutcomeFields {
    fn from(outcome: TerminalOutcome) -> Self {
        let ended = |outcome, reason_code| Self {
            outcome,
            provider_payment_reference: None,
            tender_brand: None,
            provider_refundable: None,
            reason_code: Some(reason_code),
        };
        match outcome {
            TerminalOutcome::Captured {
                provider_payment_reference,
                tender_brand,
                provider_refundable,
            } => Self {
                outcome: OutcomeName::Captured,
                provider_payment_reference: Some(provider_payment_reference),
                tender_brand: Some(tender_brand),
                provider_refundable: Some(provider_refundable),
                reason_code: None,
            },
            TerminalOutcome::Declined { reason_code } => ended(OutcomeName::Declined, reason_code),
            TerminalOutcome::Cancelled { reason_code } => {
                ended(OutcomeName::Cancelled, reason_code)
            }
            TerminalOutcome::Indeterminate { reason_code } => {
                ended(OutcomeName::Indeterminate, reason_code)
            }
        }
    }
}

impl TryFrom<OutcomeFields> for TerminalOutcome {
    type Error = String;

    fn try_from(fields: OutcomeFields) -> Result<Self, String> {
        let name = fields.outcome;
        match (
            name,
            fields.provider_payment_reference,
            fields.tender_brand,
            fields.provider_refundable,
            fields.reason_code,
        ) {
            (
                OutcomeName::Captured,
                Some(provider_payment_reference),
                Some(tender_brand),
                Some(provider_refundable),
                None,
            ) => Ok(Self::Captured {
                provider_payment_reference,
                tender_brand,
                provider_refundable,
            }),
            (OutcomeName::Declined, None, None, None, Some(reason_code)) => {
                Ok(Self::Declined { reason_code })
            }
            (OutcomeName::Cancelled, None, None, None, Some(reason_code)) => {
                Ok(Self::Cancelled { reason_code })
            }
            (OutcomeName::Indeterminate, None, None, None, Some(reason_code)) => {
                Ok(Self::Indeterminate { reason_code })
            }
            (
                OutcomeName::Captured
                | OutcomeName::Declined
                | OutcomeName::Cancelled
                | OutcomeName::Indeterminate,
                ..,
            ) => Err(format!(
                "a {name:?} attempt has the fields of another outcome"
            )),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct JournaledTerminalAttempt {
    payment_attempt_id: String,
    source_key: String,
    amount_minor: u64,
    currency: String,
    payment_method: String,
    #[serde(flatten, with = "outcome_fields")]
    outcome: TerminalOutcome,
}

mod outcome_fields {
    use serde::{Deserialize, Deserializer, Serialize, Serializer, de::Error};

    use super::{OutcomeFields, TerminalOutcome};

    pub fn serialize<S: Serializer>(
        outcome: &TerminalOutcome,
        serializer: S,
    ) -> Result<S::Ok, S::Error> {
        OutcomeFields::from(outcome.clone()).serialize(serializer)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(
        deserializer: D,
    ) -> Result<TerminalOutcome, D::Error> {
        TerminalOutcome::try_from(OutcomeFields::deserialize(deserializer)?)
            .map_err(D::Error::custom)
    }
}

pub enum TerminalAction {
    /// Send this `terminal_result` message immediately over the WebSocket.
    SendResult(Value),
    /// Simulate a mid-flight socket drop after persisting the settled outcome
    /// to disk so the next reconnect + `terminal_inquire` recovers it.
    SimulateSocketDrop,
}

pub struct TerminalJournal {
    path: PathBuf,
    attempts: BTreeMap<String, JournaledTerminalAttempt>,
}

impl TerminalJournal {
    pub fn load(folder: &Path) -> Result<Self, String> {
        let path = folder.join("inflight-terminals.json");
        let attempts = journal::load(&path)?;
        Ok(Self { path, attempts })
    }

    fn persist(&self) -> Result<(), String> {
        journal::save(&self.path, &self.attempts)
    }

    pub fn handle_collect(
        &mut self,
        message: &Value,
        rules: &[SimulatedTerminalRule],
    ) -> Result<TerminalAction, String> {
        let request_id = str_field(message, "requestId")?;
        let source_key = str_field(message, "sourceKey")?;
        let attempt_id = str_field(message, "paymentAttemptId")?;
        let amount_minor = message
            .get("amountMinor")
            .and_then(Value::as_u64)
            .ok_or("terminal_collect missing amountMinor")?;
        let currency = str_field(message, "currency")?;
        let payment_method = str_field(message, "paymentMethod")?;

        // Idempotency: if this attempt is already journaled, never re-charge;
        // return the persisted outcome.
        if let Some(existing) = self.attempts.get(attempt_id) {
            return Ok(TerminalAction::SendResult(result_message(
                request_id, existing,
            )));
        }

        let matched = rules.iter().find(|rule| {
            let prefix_ok = rule
                .match_attempt_prefix
                .as_deref()
                .is_none_or(|prefix| attempt_id.starts_with(prefix));
            let method_ok = rule
                .payment_method
                .as_deref()
                .is_none_or(|method| method == payment_method);
            prefix_ok && method_ok
        });

        let simulated = matched.map_or(SimulatedOutcome::Captured, |rule| rule.outcome);
        let reason = |fallback: &str| {
            matched
                .and_then(|rule| rule.reason_code.clone())
                .unwrap_or_else(|| fallback.to_string())
        };
        let outcome = match simulated {
            SimulatedOutcome::Captured | SimulatedOutcome::DropThenRecover => {
                let (default_brand, provider_refundable) = match payment_method {
                    "felica" => ("FELICA_TRANSPORTATION", false),
                    "qr_code" => ("PAYPAY", true),
                    _ => ("VISA", true),
                };
                TerminalOutcome::Captured {
                    provider_payment_reference: format!("stera_sim_{attempt_id}"),
                    tender_brand: matched
                        .and_then(|rule| rule.tender_brand.clone())
                        .unwrap_or_else(|| default_brand.to_string()),
                    provider_refundable,
                }
            }
            SimulatedOutcome::Declined => TerminalOutcome::Declined {
                reason_code: reason("card_declined"),
            },
            SimulatedOutcome::Cancelled => TerminalOutcome::Cancelled {
                reason_code: reason("operator_cancelled"),
            },
            SimulatedOutcome::Indeterminate => TerminalOutcome::Indeterminate {
                reason_code: reason("lan_timeout"),
            },
        };
        let entry = JournaledTerminalAttempt {
            payment_attempt_id: attempt_id.to_string(),
            source_key: source_key.to_string(),
            amount_minor,
            currency: currency.to_string(),
            payment_method: payment_method.to_string(),
            outcome,
        };

        self.attempts.insert(attempt_id.to_string(), entry.clone());
        self.persist()?;

        match simulated {
            SimulatedOutcome::DropThenRecover => Ok(TerminalAction::SimulateSocketDrop),
            SimulatedOutcome::Captured
            | SimulatedOutcome::Declined
            | SimulatedOutcome::Cancelled
            | SimulatedOutcome::Indeterminate => Ok(TerminalAction::SendResult(result_message(
                request_id, &entry,
            ))),
        }
    }

    pub fn handle_cancel(&mut self, message: &Value) -> Result<Value, String> {
        let request_id = str_field(message, "requestId")?;
        let source_key = str_field(message, "sourceKey")?;
        let attempt_id = str_field(message, "paymentAttemptId")?;
        if let Some(existing) = self.attempts.get(attempt_id) {
            return Ok(result_message(request_id, existing));
        }
        let cancelled = JournaledTerminalAttempt {
            payment_attempt_id: attempt_id.to_string(),
            source_key: source_key.to_string(),
            amount_minor: 0,
            currency: "JPY".to_string(),
            payment_method: "card".to_string(),
            outcome: TerminalOutcome::Cancelled {
                reason_code: "operator_cancelled".to_string(),
            },
        };
        self.attempts
            .insert(attempt_id.to_string(), cancelled.clone());
        self.persist()?;
        Ok(result_message(request_id, &cancelled))
    }

    pub fn handle_inquire(&self, message: &Value) -> Result<Value, String> {
        let request_id = str_field(message, "requestId")?;
        let source_key = str_field(message, "sourceKey")?;
        let attempt_id = str_field(message, "paymentAttemptId")?;
        if let Some(existing) = self.attempts.get(attempt_id) {
            return Ok(result_message(request_id, existing));
        }
        Ok(terminal_result(
            request_id,
            source_key,
            attempt_id,
            None,
            TerminalOutcome::Indeterminate {
                reason_code: "attempt_not_found".to_string(),
            },
        ))
    }
}

fn result_message(request_id: &str, entry: &JournaledTerminalAttempt) -> Value {
    terminal_result(
        request_id,
        &entry.source_key,
        &entry.payment_attempt_id,
        Some(&entry.payment_method),
        entry.outcome.clone(),
    )
}

fn terminal_result(
    request_id: &str,
    source_key: &str,
    attempt_id: &str,
    payment_method: Option<&str>,
    outcome: TerminalOutcome,
) -> Value {
    let fields = OutcomeFields::from(outcome);
    json!({
        "type": "terminal_result",
        "requestId": request_id,
        "sourceKey": source_key,
        "paymentAttemptId": attempt_id,
        "outcome": fields.outcome,
        "providerPaymentReference": fields.provider_payment_reference,
        "paymentMethod": payment_method,
        "tenderBrand": fields.tender_brand,
        "providerRefundable": fields.provider_refundable,
        "reasonCode": fields.reason_code,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("shop_gateway_test_{label}_{nanos}"));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn simulated_stera_card_felica_qr_and_drop_recovery() {
        let dir = temp_dir("stera");
        let rules = vec![
            SimulatedTerminalRule {
                match_attempt_prefix: Some("att_decline".to_string()),
                payment_method: None,
                outcome: SimulatedOutcome::Declined,
                tender_brand: None,
                reason_code: Some("insufficient_funds".to_string()),
            },
            SimulatedTerminalRule {
                match_attempt_prefix: Some("att_drop".to_string()),
                payment_method: None,
                outcome: SimulatedOutcome::DropThenRecover,
                tender_brand: Some("FELICA_TRANSPORTATION".to_string()),
                reason_code: None,
            },
        ];

        {
            let mut journal = TerminalJournal::load(&dir).expect("load");
            // 1. Card capture
            let action = journal
                .handle_collect(
                    &json!({
                        "type": "terminal_collect",
                        "requestId": "req_1",
                        "sourceKey": "stera-counter-1",
                        "paymentAttemptId": "att_card_1",
                        "amountMinor": 1200,
                        "currency": "JPY",
                        "paymentMethod": "card",
                        "expiresAt": "2026-11-19T12:00:00Z"
                    }),
                    &rules,
                )
                .expect("collect card");
            match action {
                TerminalAction::SendResult(msg) => {
                    assert_eq!(msg["outcome"], "captured");
                    assert_eq!(msg["tenderBrand"], "VISA");
                    assert_eq!(msg["providerRefundable"], true);
                }
                TerminalAction::SimulateSocketDrop => panic!("unexpected drop"),
            }

            // 2. FeliCa capture marks providerRefundable: false
            let felica = journal
                .handle_collect(
                    &json!({
                        "type": "terminal_collect",
                        "requestId": "req_2",
                        "sourceKey": "stera-counter-1",
                        "paymentAttemptId": "att_felica_1",
                        "amountMinor": 650,
                        "currency": "JPY",
                        "paymentMethod": "felica",
                        "expiresAt": "2026-11-19T12:00:00Z"
                    }),
                    &rules,
                )
                .expect("collect felica");
            match felica {
                TerminalAction::SendResult(msg) => {
                    assert_eq!(msg["outcome"], "captured");
                    assert_eq!(msg["tenderBrand"], "FELICA_TRANSPORTATION");
                    assert_eq!(msg["providerRefundable"], false);
                }
                TerminalAction::SimulateSocketDrop => panic!("unexpected drop"),
            }

            // 3. Declined attempt
            let decline = journal
                .handle_collect(
                    &json!({
                        "type": "terminal_collect",
                        "requestId": "req_3",
                        "sourceKey": "stera-counter-1",
                        "paymentAttemptId": "att_decline_1",
                        "amountMinor": 500,
                        "currency": "JPY",
                        "paymentMethod": "card",
                        "expiresAt": "2026-11-19T12:00:00Z"
                    }),
                    &rules,
                )
                .expect("collect decline");
            match decline {
                TerminalAction::SendResult(msg) => {
                    assert_eq!(msg["outcome"], "declined");
                    assert_eq!(msg["reasonCode"], "insufficient_funds");
                }
                TerminalAction::SimulateSocketDrop => panic!("unexpected drop"),
            }

            // 4. Mid-flight drop persists captured attempt to disk
            let drop_action = journal
                .handle_collect(
                    &json!({
                        "type": "terminal_collect",
                        "requestId": "req_4",
                        "sourceKey": "stera-counter-1",
                        "paymentAttemptId": "att_drop_1",
                        "amountMinor": 980,
                        "currency": "JPY",
                        "paymentMethod": "felica",
                        "expiresAt": "2026-11-19T12:00:00Z"
                    }),
                    &rules,
                )
                .expect("collect drop");
            assert!(matches!(drop_action, TerminalAction::SimulateSocketDrop));
        }

        // Reload journal after simulated gateway restart and recover via terminal_inquire.
        let reloaded = TerminalJournal::load(&dir).expect("reload");
        let inquired = reloaded
            .handle_inquire(&json!({
                "type": "terminal_inquire",
                "requestId": "req_inquire_4",
                "sourceKey": "stera-counter-1",
                "paymentAttemptId": "att_drop_1"
            }))
            .expect("inquire");
        assert_eq!(inquired["outcome"], "captured");
        assert_eq!(inquired["providerPaymentReference"], "stera_sim_att_drop_1");
        assert_eq!(inquired["tenderBrand"], "FELICA_TRANSPORTATION");
        assert_eq!(inquired["providerRefundable"], false);

        let _ = fs::remove_dir_all(&dir);
    }
}
