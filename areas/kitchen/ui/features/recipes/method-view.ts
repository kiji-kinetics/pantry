import React from "react";
import { useUserPreferences } from "@kiji-kinetics/ui/preferences/context";

/**
 * Whether the Recipes page shows the method of each recipe, and the way to
 * change it. The choice is an account preference (area `recipes`), so it
 * follows the person to each device. A page with no account, such as the
 * Kitchen preview, keeps the choice for the visit.
 */
export function useMethodShown(): readonly [
  shown: boolean,
  show: (shown: boolean) => void,
] {
  const owner = useUserPreferences("recipes");
  const [here, setHere] = React.useState(false);
  if (owner === null) return [here, setHere];
  const document = owner.document("recipes");
  return [
    document.area === "recipes" && document.values.methodShown,
    (shown) =>
      owner.edit({
        area: "recipes",
        command: { kind: "set_method_shown", shown },
      }),
  ];
}
