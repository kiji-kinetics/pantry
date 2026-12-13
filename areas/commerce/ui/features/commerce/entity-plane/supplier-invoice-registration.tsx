import React from "react";
import { toast } from "sonner";
import { normalizeInvoiceRegistrationNumber } from "@kiji-kinetics/control-api";
import { controlRefusalCode } from "@kiji-kinetics/control/portal/control-client";
import { Button } from "@kiji-kinetics/ui/index";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { useMutation, type Mutation } from "@kiji-kinetics/ui/use-mutation";
import {
  setSupplierInvoiceRegistration,
  type CommerceMutationTransport,
} from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import {
  ENTITY_PLANE_MESSAGES,
  entityPlaneText,
} from "./entity-plane-messages";
import { COMMERCE_VALUE_ABSENT } from "./presentation";

type EditorProps = Readonly<{
  organisationId: string;
  supplierId: string;
  /** The number that the directory holds, or null. */
  current: string | null;
  mutate: CommerceMutationTransport;
}>;

/**
 * A supplier's invoice registration number (T-number) on its record page, for
 * an admin: the number and Edit, or one field in place with Save and Cancel.
 * The field takes the number as it is on an invoice; the page shows the plain
 * form that the route stored.
 */
export function SupplierInvoiceRegistrationEditor(
  props: EditorProps,
): React.ReactNode {
  const text = useMessages(ENTITY_PLANE_MESSAGES).supplier;
  const common = useMessages(COMMON_MESSAGES);
  const [shown, setShown] = React.useState(props.current);
  const [editing, setEditing] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const hintId = React.useId();
  const save = useMutation(saveNumber.bind(null, props));
  const saving = save.state("save").kind === "running";
  if (!editing)
    return (
      <span className="supplier-invoice-registration">
        <span data-absent={shown === null ? "true" : undefined}>
          {shown ?? COMMERCE_VALUE_ABSENT}
        </span>
        <Button
          variant="link"
          aria-label={text.editInvoiceRegistrationLabel}
          onClick={setEditing.bind(null, true)}
        >
          {text.editInvoiceRegistration}
        </Button>
      </span>
    );
  return (
    <form
      className="supplier-invoice-registration-form"
      onSubmit={submitNumber.bind(null, save, setShown, setEditing, setProblem)}
    >
      <input
        name="invoiceRegistrationNumber"
        defaultValue={shown ?? ""}
        aria-label={text.invoiceRegistrationNumber}
        aria-describedby={hintId}
        aria-invalid={problem === null ? undefined : true}
        maxLength={64}
        placeholder="T1234567890123"
        autoComplete="off"
        autoFocus
      />
      <Button type="submit" variant="primary" disabled={saving}>
        {saving ? text.savingInvoiceRegistration : text.saveInvoiceRegistration}
      </Button>
      <Button
        variant="secondary"
        disabled={saving}
        onClick={cancelEditing.bind(null, setEditing, setProblem)}
      >
        {common.cancel}
      </Button>
      <small id={hintId}>{text.invoiceRegistrationHint}</small>
      {problem === null ? null : (
        <p className="error-text" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

function saveNumber(
  props: EditorProps,
  invoiceRegistrationNumber: string | null,
  idempotencyKey: string,
): Promise<string | null> {
  return setSupplierInvoiceRegistration(
    props.organisationId,
    props.supplierId,
    invoiceRegistrationNumber,
    idempotencyKey,
    props.mutate,
  );
}

async function submitNumber(
  save: Mutation<"save", string | null, string | null>,
  setShown: React.Dispatch<React.SetStateAction<string | null>>,
  setEditing: React.Dispatch<React.SetStateAction<boolean>>,
  setProblem: React.Dispatch<React.SetStateAction<string | null>>,
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  event.preventDefault();
  const text = entityPlaneText().supplier;
  const field = new FormData(event.currentTarget).get(
    "invoiceRegistrationNumber",
  );
  const number = normalizeInvoiceRegistrationNumber(
    typeof field === "string" ? field : null,
  );
  if (!number.ok) {
    setProblem(text.invoiceRegistrationInvalid);
    return;
  }
  const outcome = await save.run("save", number.value);
  if (outcome.kind === "busy") return;
  if (outcome.kind === "failed") {
    setProblem(
      controlRefusalCode(outcome.error) ===
        "invoice_registration_number_invalid"
        ? text.invoiceRegistrationInvalid
        : text.invoiceRegistrationFailed,
    );
    return;
  }
  setShown(outcome.value);
  setProblem(null);
  setEditing(false);
  toast.success(
    outcome.value === null
      ? text.invoiceRegistrationRemoved
      : text.invoiceRegistrationSaved,
  );
}

function cancelEditing(
  setEditing: React.Dispatch<React.SetStateAction<boolean>>,
  setProblem: React.Dispatch<React.SetStateAction<string | null>>,
): void {
  setProblem(null);
  setEditing(false);
}
