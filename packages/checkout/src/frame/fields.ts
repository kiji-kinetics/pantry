import {
  KONBINI_STORES,
  type Payer,
  type PayerField,
} from "../shared/methods.ts";
import type { Texts } from "./texts.ts";
import { el } from "./view.ts";

const INPUTS: Readonly<
  Record<
    Exclude<PayerField, "konbiniStore">,
    Readonly<{ type: string; autocomplete: AutoFill }>
  >
> = {
  familyName: { type: "text", autocomplete: "family-name" },
  givenName: { type: "text", autocomplete: "given-name" },
  familyNameKana: { type: "text", autocomplete: "off" },
  givenNameKana: { type: "text", autocomplete: "off" },
  email: { type: "email", autocomplete: "email" },
  phone: { type: "tel", autocomplete: "tel" },
};

const FORMS: Readonly<Partial<Record<PayerField, RegExp>>> = {
  email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/u,
  phone: /^[+0-9][0-9 ()-]{5,30}$/u,
  familyNameKana: /^[\p{Script=Katakana}ー・\s]+$/u,
  givenNameKana: /^[\p{Script=Katakana}ー・\s]+$/u,
};

/** A value that the buyer gave and that has the form of its field. */
export function isComplete(field: PayerField, payer: Payer): boolean {
  const value = payer[field]?.trim() ?? "";
  if (field === "konbiniStore")
    return KONBINI_STORES.some((store) => store === value);
  return value !== "" && (FORMS[field]?.test(value) ?? true);
}

/** The inputs of what a method needs. */
export type PayerForm = Readonly<{
  elements: readonly HTMLElement[];
  first: HTMLElement | null;
  /** The values when each one is valid. Else it shows what is wrong. */
  accept(): Payer | null;
}>;

export function payerForm(
  fields: readonly PayerField[],
  payer: Payer,
  texts: Texts,
  formId: string,
): PayerForm {
  const rows = fields.map((field) => {
    const id = `field-${field}`;
    const errorId = `${id}-error`;
    const common = {
      id,
      name: field,
      required: true,
      attributes: { form: formId, "aria-describedby": errorId },
    };
    const input =
      field === "konbiniStore"
        ? el(
            "select",
            common,
            el("option", { value: "", textContent: texts.chooseStore }),
            ...KONBINI_STORES.map((store) =>
              el("option", { value: store, textContent: texts.stores[store] }),
            ),
          )
        : el("input", { ...common, ...INPUTS[field] });
    input.value = payer[field] ?? "";
    const error = el("p", { className: "field-error", id: errorId });
    const check = (): boolean => {
      const valid = isComplete(field, { [field]: input.value });
      error.textContent = valid ? "" : texts.errorField(texts.fields[field]);
      input.setAttribute("aria-invalid", String(!valid));
      return valid;
    };
    // Not when the field loses the focus: the click that takes the focus
    // would miss a button that moves.
    input.oninput = () => {
      if (error.textContent !== "") check();
    };
    const row = el(
      "div",
      { className: "field" },
      el("label", { htmlFor: id, textContent: texts.fields[field] }),
      input,
      error,
    );
    return { field, input, row, check };
  });
  return {
    elements: rows.map(({ row }) => row),
    first: rows[0]?.input ?? null,
    accept() {
      const wrong = rows.filter(({ check }) => !check());
      if (wrong[0] !== undefined) {
        wrong[0].input.focus();
        return null;
      }
      return Object.fromEntries(
        rows.map(({ field, input }) => [field, input.value.trim()]),
      );
    },
  };
}
