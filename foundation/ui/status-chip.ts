export type StatusChipStatus =
  | { readonly kind: "neutral"; readonly label: string }
  | { readonly kind: "info"; readonly label: string }
  | { readonly kind: "success"; readonly label: string }
  | { readonly kind: "warning"; readonly label: string }
  | { readonly kind: "danger"; readonly label: string };
