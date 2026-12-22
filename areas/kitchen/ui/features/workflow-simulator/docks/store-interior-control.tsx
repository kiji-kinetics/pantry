import { floorPlanWorkspace } from "../floor-plan-workspace";
import type { BakeryStoreInteriorAction } from "@kiji-kinetics/bakery-model/bakery-surface";
import { applyFloorPlanCommand } from "../floor-plan-commands";
import React from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Armchair, Check, RotateCcw } from "lucide-react";
import {
  FIXTURE_FINISH_CHOICES,
  FLOOR_MATERIAL_CHOICES,
  LIGHTING_STYLE_CHOICES,
  STORE_INTERIOR_PRESETS,
  STORE_INTERIOR_PRESET_ORDER,
  WALL_HEIGHT_CHOICES,
  WALL_MATERIAL_CHOICES,
  getStoreInteriorDesign,
  interiorText,
  subscribeStoreInteriorDesign,
  type FixtureFinishId,
  type FloorMaterialId,
  type InteriorChoice,
  type LightingStyleId,
  type WallHeightMode,
  type WallMaterialId,
} from "../store-interior-design";
import { GlideHighlight } from "@kiji-kinetics/ui/glide-highlight";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";

const MESSAGES = defineMessages({
  en: {
    gantry: "Show gantry",
    gantryHint: "Wall-mounted beam and cobot · Visual preview",
    oven: "Oven position",
    rack: "Tray rack",
    terrace: "Show outdoor table",
    rackHint: "Move the oven at least 160 mm off centre to fit the rack.",
    position: (mm: number) =>
      mm === 0
        ? "Centred"
        : Math.abs(mm) + " mm " + (mm < 0 ? "left" : "right"),
    trigger: "Store interior design & materials",
    tooltip: "Store interior design",
    theme: "Store interior theme",
    floor: "Floor material",
    wall: "Wall & wainscot material",
    fixture: "Storefront & fixture metal",
    lighting: "Overhead lighting fixtures",
    wallHeight: "Wall cutaway height",
    furnishings: "Show café furniture",
    furnishingsHint: "Drag any furniture piece in 3D to rearrange",
    resetRoom: "Reset room & furniture layout",
    resetRoomHint: "Restore default positions for this floor plan",
  },
  ja: {
    gantry: "ガントリーを表示",
    gantryHint: "壁固定式の梁と協働ロボットのプレビュー",
    oven: "オーブンの位置",
    rack: "天板ラック",
    terrace: "屋外のテーブルを表示",
    rackHint:
      "ラックを置くには、オーブンを中心から160 mm以上ずらしてください。",
    position: (mm: number) =>
      mm === 0 ? "中央" : (mm < 0 ? "左" : "右") + Math.abs(mm) + " mm",
    trigger: "店内のデザインと素材",
    tooltip: "店内のデザイン",
    theme: "店内のテーマ",
    floor: "床の素材",
    wall: "壁と腰壁の素材",
    fixture: "店頭と金物の金属",
    lighting: "天井の照明",
    wallHeight: "壁の断面の高さ",
    furnishings: "カフェの家具を表示",
    furnishingsHint: "3D表示で家具をドラッグして並べ替えます",
    resetRoom: "部屋と家具の配置をリセット",
    resetRoomHint: "この間取り図の初期の位置に戻します",
  },
});

function Swatch(props: Readonly<{ hex: string }>): React.ReactNode {
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-block",
        width: 12,
        height: 12,
        borderRadius: 3,
        backgroundColor: props.hex,
        border: "1px solid rgba(0, 0, 0, 0.22)",
        flexShrink: 0,
      }}
    />
  );
}

function renderChoiceItem<T extends string>(
  onSelect: (id: T) => void,
  choice: InteriorChoice<T>,
): React.ReactNode {
  return (
    <DropdownMenu.RadioItem
      key={choice.id}
      value={choice.id}
      onSelect={() => onSelect(choice.id)}
    >
      <span className="workflow-speed-indicator">
        <DropdownMenu.ItemIndicator>
          <Check size={15} aria-hidden="true" />
        </DropdownMenu.ItemIndicator>
      </span>
      <Swatch hex={choice.swatchHex} />
      <span className="workflow-labels-choice">
        <span>{interiorText(choice).label}</span>
        <small>{interiorText(choice).detail}</small>
      </span>
    </DropdownMenu.RadioItem>
  );
}

function FujiiControls() {
  const messages = useMessages(MESSAGES);
  const options = React.useSyncExternalStore(
    floorPlanWorkspace.subscribePlacements,
    floorPlanWorkspace.getFujiiOptions,
    floorPlanWorkspace.getFujiiOptions,
  );
  const { offsetMm, showRack, showTerrace } = options;
  return (
    <>
      <DropdownMenu.Label className="preference-appearance-label">
        {messages.oven} · {messages.position(offsetMm)}
      </DropdownMenu.Label>
      <input
        type="range"
        aria-label={messages.oven}
        aria-valuetext={messages.position(offsetMm)}
        min={-170}
        max={200}
        step={10}
        style={{ width: "90%", marginInline: "5%" }}
        value={offsetMm}
        onKeyDown={preserveSliderKeys}
        onChange={(event) =>
          floorPlanWorkspace.setFujiiOptions(
            {
              offsetMm: event.currentTarget.valueAsNumber,
              showRack,
              showTerrace,
            },
            messages.oven,
          )
        }
      />
      <DropdownMenu.CheckboxItem
        checked={showRack}
        onSelect={keepMenuOpen}
        onCheckedChange={(checked) =>
          floorPlanWorkspace.setFujiiOptions(
            { offsetMm, showRack: checked === true, showTerrace },
            messages.rack,
          )
        }
      >
        <span className="workflow-speed-indicator">
          <DropdownMenu.ItemIndicator>
            <Check size={15} />
          </DropdownMenu.ItemIndicator>
        </span>
        <span className="workflow-labels-choice">
          <span>{messages.rack}</span>
          {showRack && Math.abs(offsetMm) < 160 && (
            <small>{messages.rackHint}</small>
          )}
        </span>
      </DropdownMenu.CheckboxItem>
      <DropdownMenu.CheckboxItem
        checked={showTerrace}
        onSelect={keepMenuOpen}
        onCheckedChange={(checked) =>
          floorPlanWorkspace.setFujiiOptions(
            { offsetMm, showRack, showTerrace: checked === true },
            messages.terrace,
          )
        }
      >
        <span className="workflow-speed-indicator">
          <DropdownMenu.ItemIndicator>
            <Check size={15} />
          </DropdownMenu.ItemIndicator>
        </span>
        {messages.terrace}
      </DropdownMenu.CheckboxItem>
      <DropdownMenu.Separator />
    </>
  );
}
function toggleGantry(checked: boolean) {
  interior({ kind: "set_gantry", showGantry: checked });
}

function keepMenuOpen(event: Event) {
  event.preventDefault();
}
function preserveSliderKeys(event: React.KeyboardEvent<HTMLInputElement>) {
  if (
    event.key.startsWith("Arrow") ||
    event.key === "Home" ||
    event.key === "End"
  )
    event.stopPropagation();
}

export function StoreInteriorDesignControl(
  props: Readonly<{ disabled?: boolean }>,
): React.ReactNode {
  const room = React.useSyncExternalStore(
    floorPlanWorkspace.subscribePlan,
    floorPlanWorkspace.getActivePlan,
    floorPlanWorkspace.getActivePlan,
  );
  const design = React.useSyncExternalStore(
    subscribeStoreInteriorDesign,
    getStoreInteriorDesign,
    getStoreInteriorDesign,
  );
  const messages = useMessages(MESSAGES);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="workflow-labels-trigger"
          disabled={props.disabled}
          aria-label={messages.trigger}
          data-tooltip={messages.tooltip}
        >
          <Armchair aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="workflow-more-menu workflow-labels-menu"
          side="top"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label={messages.tooltip}
          style={{
            maxHeight: "min(78vh, 560px)",
            overflowY: "auto",
            minWidth: 300,
          }}
        >
          <GlideHighlight target="[data-highlighted]" />
          {room === "nihonbashi-duke-scala" && (
            <>
              <DropdownMenu.CheckboxItem
                checked={design.showGantry}
                onCheckedChange={toggleGantry}
              >
                <span className="workflow-speed-indicator">
                  <DropdownMenu.ItemIndicator>
                    <Check size={15} />
                  </DropdownMenu.ItemIndicator>
                </span>
                <span className="workflow-labels-choice">
                  <span>{messages.gantry}</span>
                  <small>{messages.gantryHint}</small>
                </span>
              </DropdownMenu.CheckboxItem>
              <DropdownMenu.Separator />
            </>
          )}
          {room === "mukojima-fujii-102" && <FujiiControls />}
          <DropdownMenu.Label className="preference-appearance-label">
            {messages.theme}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={design.preset}>
            {STORE_INTERIOR_PRESET_ORDER.map((presetId) => {
              const preset = STORE_INTERIOR_PRESETS[presetId];
              return (
                <DropdownMenu.RadioItem
                  key={presetId}
                  value={presetId}
                  onSelect={() =>
                    interior({ kind: "apply_preset", preset: presetId })
                  }
                >
                  <span className="workflow-speed-indicator">
                    <DropdownMenu.ItemIndicator>
                      <Check size={15} aria-hidden="true" />
                    </DropdownMenu.ItemIndicator>
                  </span>
                  <span className="workflow-labels-choice">
                    <span>{interiorText(preset).label}</span>
                    <small>{interiorText(preset).detail}</small>
                  </span>
                </DropdownMenu.RadioItem>
              );
            })}
          </DropdownMenu.RadioGroup>

          <DropdownMenu.Separator />
          <DropdownMenu.Label className="preference-appearance-label">
            {messages.floor}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={design.floorMaterial}>
            {FLOOR_MATERIAL_CHOICES.map((choice) =>
              renderChoiceItem(
                (floorMaterial: FloorMaterialId) =>
                  interior({ kind: "set_floor_material", floorMaterial }),
                choice,
              ),
            )}
          </DropdownMenu.RadioGroup>

          <DropdownMenu.Separator />
          <DropdownMenu.Label className="preference-appearance-label">
            {messages.wall}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={design.wallMaterial}>
            {WALL_MATERIAL_CHOICES.map((choice) =>
              renderChoiceItem(
                (wallMaterial: WallMaterialId) =>
                  interior({ kind: "set_wall_material", wallMaterial }),
                choice,
              ),
            )}
          </DropdownMenu.RadioGroup>

          <DropdownMenu.Separator />
          <DropdownMenu.Label className="preference-appearance-label">
            {messages.fixture}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={design.fixtureFinish}>
            {FIXTURE_FINISH_CHOICES.map((choice) =>
              renderChoiceItem(
                (fixtureFinish: FixtureFinishId) =>
                  interior({ kind: "set_fixture_finish", fixtureFinish }),
                choice,
              ),
            )}
          </DropdownMenu.RadioGroup>

          <DropdownMenu.Separator />
          <DropdownMenu.Label className="preference-appearance-label">
            {messages.lighting}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={design.lightingStyle}>
            {LIGHTING_STYLE_CHOICES.map((choice) =>
              renderChoiceItem(
                (lightingStyle: LightingStyleId) =>
                  interior({ kind: "set_lighting_style", lightingStyle }),
                choice,
              ),
            )}
          </DropdownMenu.RadioGroup>

          <DropdownMenu.Separator />
          <DropdownMenu.Label className="preference-appearance-label">
            {messages.wallHeight}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={design.wallHeightMode}>
            {WALL_HEIGHT_CHOICES.map((choice) =>
              renderChoiceItem(
                (wallHeightMode: WallHeightMode) =>
                  interior({ kind: "set_wall_height", wallHeightMode }),
                choice,
              ),
            )}
          </DropdownMenu.RadioGroup>

          <DropdownMenu.Separator />
          <DropdownMenu.CheckboxItem
            checked={design.showFurnishings}
            onCheckedChange={(checked) =>
              interior({
                kind: "set_furnishings",
                showFurnishings: Boolean(checked),
              })
            }
          >
            <span className="workflow-speed-indicator">
              <DropdownMenu.ItemIndicator>
                <Check size={15} aria-hidden="true" />
              </DropdownMenu.ItemIndicator>
            </span>
            <span className="workflow-labels-choice">
              <span>{messages.furnishings}</span>
              <small>{messages.furnishingsHint}</small>
            </span>
          </DropdownMenu.CheckboxItem>
          <DropdownMenu.Item
            onSelect={() =>
              applyFloorPlanCommand({
                kind: "reset",
                action: "reset_appliances",
              })
            }
          >
            <span className="workflow-speed-indicator">
              <RotateCcw size={15} aria-hidden="true" />
            </span>
            <span className="workflow-labels-choice">
              <span>{messages.resetRoom}</span>
              <small>{messages.resetRoomHint}</small>
            </span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

// The person and the agent change the interior through one command.
function interior(action: BakeryStoreInteriorAction): void {
  applyFloorPlanCommand({ kind: "interior", action });
}
