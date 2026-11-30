import React from "react";
import "./product-thumb.css";

/*
 * The picture of one product in a Kitchen list: its photo, or a gradient from
 * its name when the product has no photo or the photo does not load. Costs &
 * margins and the recipe list show the same picture for the same product.
 */

const ORB_GRADIENTS: readonly string[] = [
  "linear-gradient(135deg, #f59e0b, #fbbf24 58%, #fde68a)",
  "linear-gradient(135deg, #78350f, #b45309 60%, #fcd34d)",
  "linear-gradient(135deg, #047857, #10b981 60%, #a7f3d0)",
  "linear-gradient(135deg, #ea580c, #fb923c 60%, #fed7aa)",
  "linear-gradient(135deg, #18181b, #52525b 62%, #a1a1aa)",
  "linear-gradient(135deg, #92400e, #d97706 60%, #fde68a)",
  "linear-gradient(135deg, #be123c, #fb7185 62%, #fecdd3)",
  "linear-gradient(135deg, #4f46e5, #818cf8 62%, #e0e7ff)",
  "linear-gradient(135deg, #57534e, #a8a29e 62%, #e7e5e4)",
];

function pickProductGradient(title: string): string {
  const lower = title.toLowerCase();
  if (lower.includes("matcha") || lower.includes("pistachio")) {
    return "linear-gradient(135deg, #047857, #10b981 60%, #a7f3d0)";
  }
  if (lower.includes("sesame") || lower.includes("charcoal")) {
    return "linear-gradient(135deg, #18181b, #52525b 64%, #a1a1aa)";
  }
  if (
    lower.includes("coffee") ||
    lower.includes("espresso") ||
    lower.includes("chocolate") ||
    lower.includes("cacao")
  ) {
    return "linear-gradient(135deg, #78350f, #b45309 60%, #fcd34d)";
  }
  if (
    lower.includes("houjicha") ||
    lower.includes("tea") ||
    lower.includes("earl")
  ) {
    return "linear-gradient(135deg, #57534e, #a8a29e 64%, #e7e5e4)";
  }
  if (
    lower.includes("citrus") ||
    lower.includes("ginger") ||
    lower.includes("yuzu") ||
    lower.includes("orange")
  ) {
    return "linear-gradient(135deg, #ea580c, #fb923c 60%, #fed7aa)";
  }
  if (
    lower.includes("berry") ||
    lower.includes("strawberry") ||
    lower.includes("cherry") ||
    lower.includes("apple pie")
  ) {
    return "linear-gradient(135deg, #be123c, #fb7185 62%, #fecdd3)";
  }
  if (
    lower.includes("hazelnut") ||
    lower.includes("almond") ||
    lower.includes("pecan")
  ) {
    return "linear-gradient(135deg, #92400e, #d97706 60%, #fde68a)";
  }
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0;
  }
  return (
    ORB_GRADIENTS[Math.abs(hash) % ORB_GRADIENTS.length] ??
    "linear-gradient(135deg, #f59e0b, #fbbf24 58%, #fde68a)"
  );
}

export function ProductThumb(
  props: Readonly<{
    title: string;
    imageUrl?: string | null;
    /** `row` is the size for a list row; the default fits a table cell. */
    size?: "cell" | "row";
  }>,
): React.ReactNode {
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null);
  const url = props.imageUrl?.trim() ?? "";
  const size = props.size ?? "cell";
  if (url.length > 0 && failedUrl !== url) {
    return (
      <img
        className="product-thumb"
        data-size={size}
        src={url}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailedUrl(url)}
      />
    );
  }
  return (
    <span
      className="product-thumb product-thumb-orb"
      data-size={size}
      style={{ background: pickProductGradient(props.title) }}
      aria-hidden="true"
    />
  );
}
