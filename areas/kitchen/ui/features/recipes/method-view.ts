import React from "react";
import { useUserPreferences } from "@kiji-kinetics/ui/preferences/context";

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
