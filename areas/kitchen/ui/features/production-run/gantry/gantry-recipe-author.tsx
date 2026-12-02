import React from "react";
import type { GantryStation } from "@kiji-kinetics/bakery-model/bakery-physics";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { prepareGantryBakeRecipe } from "../oven-recipe-file";
import { RecipeChoice } from "../shared/recipe-form";

type Props = Readonly<{ prepared(source: OvenRunSource): void }>;

const MOUNTS: readonly Readonly<{
  value: GantryStation["mount"];
  label: string;
}>[] = [
  { value: "option-a1", label: "Option A1 · Direct ceiling rail (0 pillars)" },
  {
    value: "option-a2",
    label: "Option A2 · Hidden rear-wall C-frame (lease fallback)",
  },
];

const MODES: readonly Readonly<{
  value: GantryStation["mode"];
  label: string;
}>[] = [
  {
    value: "full-bake-cycle",
    label: "Full bake cycle (Prep → Oven Rail #2 → Bake → Cooling Rack #7)",
  },
  {
    value: "load-oven",
    label: "Load oven only (Prep table → Oven Rail #2)",
  },
  {
    value: "unload-to-rack",
    label: "Unload to cooling rack (Oven Rail #2 → Rack Slot #7)",
  },
];

const FAULTS: readonly Readonly<{
  value: GantryStation["fault"];
  label: string;
}>[] = [
  { value: "none", label: "Nominal bake (verify settled receipts)" },
  { value: "closed-door", label: "Closed oven door (safety interlock check)" },
  { value: "blocked-rack", label: "Blocked Cooling Rack Slot #7 (obstacle)" },
  { value: "lost-grip", label: "Lost clamp grip during rail transit" },
];

type State = Readonly<{
  mount: GantryStation["mount"];
  mode: GantryStation["mode"];
  fault: GantryStation["fault"];
  notice: string;
}> &
  (Readonly<{ kind: "editing" }> | Readonly<{ kind: "preparing" }>);

/** Configures a live Rust/WASM MuJoCo 4.0.0 ceiling gantry baking cell. */
export class GantryRecipeAuthor extends React.Component<Props, State> {
  state: State = {
    kind: "editing",
    mount: "option-a1",
    mode: "full-bake-cycle",
    fault: "none",
    notice: "",
  };
  private mounted = false;

  componentDidMount(): void {
    this.mounted = true;
  }

  componentWillUnmount(): void {
    this.mounted = false;
  }

  private chooseMount(value: string | null): void {
    if (value === "option-a1" || value === "option-a2")
      this.setState({ mount: value });
  }

  private chooseMode(value: string | null): void {
    if (
      value === "full-bake-cycle" ||
      value === "load-oven" ||
      value === "unload-to-rack"
    )
      this.setState({ mode: value });
  }

  private chooseFault(value: string | null): void {
    if (
      value === "none" ||
      value === "closed-door" ||
      value === "blocked-rack" ||
      value === "lost-grip"
    )
      this.setState({ fault: value });
  }

  private async prepare(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (this.state.kind !== "editing") return;
    this.setState({
      kind: "preparing",
      notice: "Preparing the ceiling gantry MuJoCo cell…",
    });
    const result = await prepareGantryBakeRecipe({
      revision: 1,
      mount: this.state.mount,
      mode: this.state.mode,
      fault: this.state.fault,
    });
    if (!this.mounted) return;
    if (result.ok) this.props.prepared(result.value);
    else this.setState({ kind: "editing", notice: result.error });
  }

  render(): React.ReactNode {
    return (
      <form aria-label="Ceiling gantry bake" onSubmit={this.prepare.bind(this)}>
        <p>
          Inverted FAIRINO FR10 on an overhead X-rail transfers 400 × 300 mm
          baking trays between the prep cradle, Maruzen MBCO-4ME Oven Rail #2,
          and Cooling Speed Rack Slot #7.
        </p>
        <p>
          Runs real 500 Hz MuJoCo 4.0.0 physics in WebAssembly with freejoint
          tray dynamics, door interlocks, and post-release settled receipts.
        </p>
        <fieldset disabled={this.state.kind === "preparing"}>
          <RecipeChoice
            label="Ceiling mount "
            items={MOUNTS}
            value={this.state.mount}
            choose={this.chooseMount.bind(this)}
          />
          <RecipeChoice
            label="Operation "
            items={MODES}
            value={this.state.mode}
            choose={this.chooseMode.bind(this)}
          />
          <RecipeChoice
            label="Process check "
            items={FAULTS}
            value={this.state.fault}
            choose={this.chooseFault.bind(this)}
          />
          <button type="submit">Prepare ceiling gantry</button>
        </fieldset>
        <p role="status">{this.state.notice}</p>
      </form>
    );
  }
}
