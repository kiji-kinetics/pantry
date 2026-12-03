import { Select } from "@kiji-kinetics/ui/select";
import {
  buildFinancierHandoffRecovery,
  type FinancierBakeOutcome,
  type FinancierBakeRecipeConfig,
  type FinancierHandoffRecoveryPreset,
} from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import type {
  FinancierBatterOutcome,
  FinancierBatterRecipeConfig,
} from "@kiji-kinetics/production-simulation/recipes/financier-batter/model";
import type {
  FinancierPackOutcome,
  FinancierPackRecipeConfig,
} from "@kiji-kinetics/production-simulation/recipes/financier-pack/model";
import type {
  CafeShiftOutcome,
  CafeShiftRecipeConfig,
} from "@kiji-kinetics/production-simulation/recipes/cafe-shift/model";
import type { BlackSesameCobotRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/black-sesame/model";
import type { GingerTeaCobotRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/ginger-tea/model";
import type { LatteRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/latte/model";
import type { PastryBenchRecipeConfig } from "../production-run/pastry-bench/pastry-bench-model";
import { calibratedHandoffAssignments } from "./production-workspace-helpers";
import type { SiphonRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/siphon/model";
import { readOvenRunFile } from "../production-run/oven-recipe-file";
import {
  prepareOvenDefinition,
  type OvenRunSource,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { defaultAssignments } from "./production-draft";
import React from "react";
import {
  bakeryFingerprint,
  parseSettings,
} from "@kiji-kinetics/bakery-model/bakery";
import {
  parseProductionScenario,
  productionDefinitionFingerprint,
} from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import { attachProductionScenario } from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import { compileProductionDraft } from "./production-draft";
import { saveProductionScenario } from "./production-scenario-api";
import { readProductionScenario } from "./production-scenario-api";
import { openPersistentWorkspaceRun } from "./shared-production-run";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { readyProduction } from "./scheduled-rehearsal";
import { productionChoices, renderItem } from "./production-workspace-choices";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { ProductionWorkspace } from "./production-workspace";
import {
  currentDraft,
  identityAfterSave,
  message,
  settingsMatch,
} from "./production-workspace-queries";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const FILES_TEXT = defineMessages({
  en: {
    cafeShift: (espresso: string, financiers: number, bakers: number) =>
      `Applied the Combined Café Shift (${espresso} g espresso · ${financiers} packed financiers · ${bakers} worker${bakers > 1 ? "s" : ""}).`,
    batter: (grams: string, cavities: number, stage: number, trays: number) =>
      `Applied Financier Batter calibration (${grams} g · ${cavities} cavities): Stage ${stage} min · ${trays} trays/batch.`,
    nominalHandoff: "Nominal cell 1 handoff",
    bake: (
      pieces: number,
      piece: string,
      grams: string,
      portion: number,
      bake: number,
      cool: number,
      perTray: number,
      handoff: string,
    ) =>
      `Applied Financier Bake calibration (${pieces} pcs @ ${piece} g · ${grams} g): Portion ${portion} min · Bake ${bake} min · Cool ${cool} min · ${perTray} pcs/tray · ${handoff}.`,
    handoffPreset: (preset: string, summary: string) =>
      `Applied Tier 2 → Tier 3 cell handoff preset (${preset}): ${summary}.`,
    pack: (
      packed: number,
      grams: string,
      demould: number,
      cooling: number,
      pack: number,
      perTray: number,
    ) =>
      `Applied Financier Pack calibration (${packed} packed · ${grams} g net): Demould ${demould} min · Crumb cool ${cooling} min · Pack ${pack} min · ${perTray} pcs/tray.`,
    route: "Production route",
    checkingRoute: "Checking the oven route file…",
    opening: "Opening production scenario…",
    opened: (name: string) =>
      `Opened “${name}” for review. Apply the preview to start a fresh run; native evidence remains separate.`,
    unchanged: (error: string) =>
      `${error} Your current run and draft are unchanged.`,
    inputsDiffer:
      "The production inputs differ from the loaded procedure. Apply the procedure inputs before saving.",
    saving: "Saving production scenario…",
    openSource:
      "Open the source scenario before saving edits to this production run.",
    enterName:
      "Enter a name and review the assigned trays, bakers and predecessors.",
    savedNewer: (name: string, id: string) =>
      `Saved “${name}” as ${id}. Current draft has newer changes.`,
    verified: (name: string, id: string) =>
      `Saved and verified “${name}”. Scenario ID: ${id}.`,
    verifiedNewer: (name: string, id: string) =>
      `Saved and verified “${name}”. Scenario ID: ${id}. Current draft has newer changes.`,
  },
  ja: {
    cafeShift: (espresso, financiers, bakers) =>
      `カフェの合同シフトを適用しました (エスプレッソ ${espresso} g · 包装したフィナンシェ${financiers}個 · 作業者${bakers}人)。`,
    batter: (grams, cavities, stage, trays) =>
      `フィナンシェ生地の校正を適用しました (${grams} g · 型${cavities}個): 準備 ${stage} min · 1バッチ${trays}天板。`,
    nominalHandoff: "セル1の通常の引き渡し",
    bake: (pieces, piece, grams, portion, bake, cool, perTray, handoff) =>
      `フィナンシェの焼成の校正を適用しました (${pieces}個 @ ${piece} g · ${grams} g): 計量・分割 ${portion} min · 焼成 ${bake} min · 冷却 ${cool} min · 1天板${perTray}個 · ${handoff}。`,
    handoffPreset: (preset, summary) =>
      `Tier 2 → Tier 3 のセル引き渡しプリセットを適用しました (${preset}): ${summary}。`,
    pack: (packed, grams, demould, cooling, pack, perTray) =>
      `フィナンシェの包装の校正を適用しました (包装${packed}個 · 正味 ${grams} g): 型外し ${demould} min · 冷却 ${cooling} min · 包装 ${pack} min · 1天板${perTray}個。`,
    route: "製造のルート",
    checkingRoute: "オーブンのルートファイルを確認中…",
    opening: "製造のシナリオを開いています…",
    opened: (name) =>
      `「${name}」を確認用に開きました。新しい実行を始めるにはプレビューを適用します。ネイティブ結果は別に残ります。`,
    unchanged: (error) => `${error} 現在の実行と下書きは変わりません。`,
    inputsDiffer:
      "製造の条件が読み込んだ手順と違います。保存の前に手順の条件を適用してください。",
    saving: "製造のシナリオを保存中…",
    openSource:
      "この製造の実行の変更を保存する前に、元のシナリオを開いてください。",
    enterName:
      "名前を入力し、割り当てた天板、作業者、前の作業を確認してください。",
    savedNewer: (name, id) =>
      `「${name}」を ${id} として保存しました。現在の下書きにはさらに新しい変更があります。`,
    verified: (name, id) =>
      `「${name}」を保存して確認しました。シナリオID: ${id}。`,
    verifiedNewer: (name, id) =>
      `「${name}」を保存して確認しました。シナリオID: ${id}。現在の下書きにはさらに新しい変更があります。`,
  },
});

function filesText(): (typeof FILES_TEXT)["en"] {
  return FILES_TEXT[portalLanguage()];
}

/** A recipe or oven workspace takes the place of the production. */
function leaveForWorkspace(workspace: ProductionWorkspace): void {
  workspace.props.playback.pause();
  workspace.props.stopSimulation();
  workspace.props.persistentOvenVisible(true);
  workspace.disposeScene();
}

export const productionRecipeViews = {
  showOven(this: ProductionWorkspace, source: OvenRunSource): void {
    leaveForWorkspace(this);
    this.setState({ oven: source });
  },

  async openSharedProduction(
    this: ProductionWorkspace,
    id: string,
  ): Promise<void> {
    const connection = this.props.connection;
    if (connection.kind !== "workspace")
      throw new Error("Open a workspace to read shared production runs.");
    const generation = ++this.generation;
    const source = await openPersistentWorkspaceRun(
      connection.organisationId,
      id,
      controlRead,
    );
    if (
      !this.mounted ||
      generation !== this.generation ||
      this.props.connection.kind !== "workspace" ||
      this.props.connection.organisationId !== connection.organisationId
    )
      return;
    this.showOven(source);
  },

  closeOven(this: ProductionWorkspace): void {
    this.props.persistentOvenVisible(false);
    this.setState({ oven: null });
  },

  showSiphon(this: ProductionWorkspace, recipe: SiphonRecipeConfig): void {
    leaveForWorkspace(this);
    this.setState({ siphon: recipe });
  },

  closeSiphon(this: ProductionWorkspace): void {
    this.props.persistentOvenVisible(false);
    this.setState({ siphon: null });
  },

  showLatte(this: ProductionWorkspace, recipe: LatteRecipeConfig): void {
    leaveForWorkspace(this);
    this.setState({ latte: recipe });
  },

  closeLatte(this: ProductionWorkspace): void {
    this.props.persistentOvenVisible(false);
    this.setState({ latte: null });
  },

  showBlackSesame(
    this: ProductionWorkspace,
    recipe: BlackSesameCobotRecipeConfig,
  ): void {
    leaveForWorkspace(this);
    this.setState({ blackSesame: recipe });
  },

  closeBlackSesame(this: ProductionWorkspace): void {
    this.props.persistentOvenVisible(false);
    this.setState({ blackSesame: null });
  },

  showGingerTea(
    this: ProductionWorkspace,
    recipe: GingerTeaCobotRecipeConfig,
  ): void {
    leaveForWorkspace(this);
    this.setState({ gingerTea: recipe });
  },

  closeGingerTea(this: ProductionWorkspace): void {
    this.props.persistentOvenVisible(false);
    this.setState({ gingerTea: null });
  },

  showFinancierBatter(
    this: ProductionWorkspace,
    recipe: FinancierBatterRecipeConfig,
  ): void {
    leaveForWorkspace(this);
    this.setState({ financierBatter: recipe });
  },

  closeFinancierBatter(this: ProductionWorkspace): void {
    this.props.persistentOvenVisible(false);
    this.setState({ financierBatter: null });
  },

  showFinancierBake(
    this: ProductionWorkspace,
    recipe: FinancierBakeRecipeConfig,
  ): void {
    leaveForWorkspace(this);
    this.setState({ financierBake: recipe });
  },

  closeFinancierBake(this: ProductionWorkspace): void {
    this.props.persistentOvenVisible(false);
    this.setState({ financierBake: null });
  },

  showFinancierPack(
    this: ProductionWorkspace,
    recipe: FinancierPackRecipeConfig,
  ): void {
    leaveForWorkspace(this);
    this.setState({ financierPack: recipe });
  },

  closeFinancierPack(this: ProductionWorkspace): void {
    this.props.persistentOvenVisible(false);
    this.setState({ financierPack: null });
  },

  showPastryBench(
    this: ProductionWorkspace,
    recipe: PastryBenchRecipeConfig,
  ): void {
    leaveForWorkspace(this);
    this.setState({ pastryBench: recipe });
  },

  closePastryBench(this: ProductionWorkspace): void {
    this.props.persistentOvenVisible(false);
    this.setState({ pastryBench: null });
  },

  showCafeShift(
    this: ProductionWorkspace,
    recipe: CafeShiftRecipeConfig,
  ): void {
    leaveForWorkspace(this);
    this.setState({ cafeShift: recipe });
  },

  closeCafeShift(this: ProductionWorkspace): void {
    this.props.persistentOvenVisible(false);
    this.setState({ cafeShift: null });
  },

  applyCafeShiftToSchedule(
    this: ProductionWorkspace,
    outcome: Variant<CafeShiftOutcome, "completed">,
  ): void {
    const currentSettings =
      this.props.session.data.kind === "ready"
        ? this.props.session.data.plan.settings
        : this.props.settings;
    const batches = outcome.financierLoads;
    const bakers = outcome.staffing === "two-workers" ? 2 : 1;
    const piecesPerTray = Math.max(7, outcome.packedFinanciers);
    const parsed = parseSettings({
      ...currentSettings,
      batches,
      bakers,
      piecesPerTray,
    });
    this.props.persistentOvenVisible(false);
    this.setState({
      cafeShift: null,
      menuHistory: [
        {
          panel: "workflow",
          catalogOpen: false,
          catalogSection: null,
          activeBatchId: null,
          authorRoute: this.state.authorRoute,
        },
      ],
      catalogOpen: false,
      catalogSection: "active-production",
      activeBatchId: null,
      panelHidden: false,
      transitionDirection: "forward",
    });
    if (parsed.kind === "valid") {
      void this.prepareDefinition(
        parsed.settings,
        defaultAssignments(parsed.settings),
        filesText().cafeShift(
          outcome.servedEspressoG.toFixed(1),
          outcome.packedFinanciers,
          bakers,
        ),
      );
    }
  },

  applyFinancierBatterToSchedule(
    this: ProductionWorkspace,
    outcome: Variant<FinancierBatterOutcome, "completed">,
  ): void {
    const currentSettings =
      this.props.session.data.kind === "ready"
        ? this.props.session.data.plan.settings
        : this.props.settings;
    const stage = outcome.emulsificationPct >= 95 ? 2 : 3;
    const traysPerBatch = outcome.mouldCavitiesYield >= 24 ? 2 : 1;
    const parsed = parseSettings({
      ...currentSettings,
      stage,
      traysPerBatch,
    });
    this.props.persistentOvenVisible(false);
    this.setState({
      financierBatter: null,
      calibratedBatter: outcome,
      menuHistory: [
        {
          panel: "workflow",
          catalogOpen: false,
          catalogSection: null,
          activeBatchId: null,
          authorRoute: this.state.authorRoute,
        },
      ],
      catalogOpen: false,
      catalogSection: "active-production",
      activeBatchId: null,
      panelHidden: false,
      transitionDirection: "forward",
    });
    if (parsed.kind === "valid") {
      void this.prepareDefinition(
        parsed.settings,
        calibratedHandoffAssignments(
          parsed.settings,
          this.state.handoffRecoveryPreset,
        ),
        filesText().batter(
          outcome.totalBatterG.toFixed(1),
          outcome.mouldCavitiesYield,
          stage,
          traysPerBatch,
        ),
      );
    }
  },

  applyFinancierBakeToSchedule(
    this: ProductionWorkspace,
    outcome: Variant<FinancierBakeOutcome, "completed">,
  ): void {
    const currentSettings =
      this.props.session.data.kind === "ready"
        ? this.props.session.data.plan.settings
        : this.props.settings;
    const piecesPerTray = outcome.acceptedPieces;
    const portion = Math.max(2, outcome.mouldCount * 2);
    const bake = outcome.peakOvenTempC >= 178 ? 14 : 15;
    const handoffPreset = outcome.handoffRecovery.preset;
    const cool = outcome.handoffRecovery.coolingBufferMin;
    const parsed = parseSettings({
      ...currentSettings,
      piecesPerTray,
      portion,
      bake,
      cool,
    });
    this.props.persistentOvenVisible(false);
    this.setState({
      financierBake: null,
      calibratedBake: outcome,
      handoffRecoveryPreset: handoffPreset,
      rackCase: handoffPreset === "nominal-handoff" ? "nominal" : "slip",
      menuHistory: [
        {
          panel: "workflow",
          catalogOpen: false,
          catalogSection: null,
          activeBatchId: null,
          authorRoute: this.state.authorRoute,
        },
      ],
      catalogOpen: false,
      catalogSection: "active-production",
      activeBatchId: null,
      panelHidden: false,
      transitionDirection: "forward",
    });
    if (parsed.kind === "valid") {
      const handoffNote =
        handoffPreset === "nominal-handoff"
          ? filesText().nominalHandoff
          : `${outcome.handoffRecovery.summary}`;
      void this.prepareDefinition(
        parsed.settings,
        calibratedHandoffAssignments(parsed.settings, handoffPreset),
        filesText().bake(
          outcome.acceptedPieces,
          outcome.pieceMassG.toFixed(1),
          outcome.bakedFinanciersG.toFixed(1),
          portion,
          bake,
          cool,
          piecesPerTray,
          handoffNote,
        ),
      );
    }
  },

  applyHandoffRecoveryPreset(
    this: ProductionWorkspace,
    preset: FinancierHandoffRecoveryPreset,
  ): void {
    const currentSettings =
      this.props.session.data.kind === "ready"
        ? this.props.session.data.plan.settings
        : this.props.settings;
    const recovery = buildFinancierHandoffRecovery(preset);
    const parsed = parseSettings({
      ...currentSettings,
      cool: recovery.coolingBufferMin,
    });
    this.setState({
      handoffRecoveryPreset: preset,
      rackCase: preset === "nominal-handoff" ? "nominal" : "slip",
    });
    if (parsed.kind === "valid") {
      void this.prepareDefinition(
        parsed.settings,
        calibratedHandoffAssignments(parsed.settings, preset),
        filesText().handoffPreset(recovery.preset, recovery.summary),
      );
    }
  },

  applyFinancierPackToSchedule(
    this: ProductionWorkspace,
    outcome: Variant<FinancierPackOutcome, "completed">,
  ): void {
    const currentSettings =
      this.props.session.data.kind === "ready"
        ? this.props.session.data.plan.settings
        : this.props.settings;
    const piecesPerTray = outcome.packedPieces;
    const demould = 2;
    const finishCooling = 10;
    const pack = outcome.packedPieces >= 15 ? 6 : 4;
    const parsed = parseSettings({
      ...currentSettings,
      piecesPerTray,
      demould,
      finishCooling,
      pack,
    });
    this.props.persistentOvenVisible(false);
    this.setState({
      financierPack: null,
      calibratedPack: outcome,
      menuHistory: [
        {
          panel: "workflow",
          catalogOpen: false,
          catalogSection: null,
          activeBatchId: null,
          authorRoute: this.state.authorRoute,
        },
      ],
      catalogOpen: false,
      catalogSection: "active-production",
      activeBatchId: null,
      panelHidden: false,
      transitionDirection: "forward",
    });
    if (parsed.kind === "valid") {
      void this.prepareDefinition(
        parsed.settings,
        calibratedHandoffAssignments(
          parsed.settings,
          this.state.handoffRecoveryPreset,
        ),
        filesText().pack(
          outcome.packedPieces,
          outcome.packedNetMassG.toFixed(1),
          demould,
          finishCooling,
          pack,
          piecesPerTray,
        ),
      );
    }
  },

  chooseAuthorRoute(
    this: ProductionWorkspace,
    authorRoute: string | null,
  ): void {
    if (
      (authorRoute === "cold-racking" || authorRoute === "oven-rack") &&
      authorRoute !== this.state.authorRoute
    )
      this.setState({
        menuHistory: [...this.state.menuHistory, this.currentMenuSnapshot()],
        authorRoute,
        transitionDirection: "forward",
      });
  },

  authorRouteChoice(this: ProductionWorkspace): React.ReactNode {
    const routes = productionChoices().authorRoutes;
    return (
      <label>
        {filesText().route}
        <Select.Root
          items={routes}
          value={this.state.authorRoute}
          onValueChange={this.chooseAuthorRoute.bind(this)}
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>{routes.map(renderItem)}</Select.Popup>
        </Select.Root>
      </label>
    );
  },
};

export const productionDefinitionFiles = {
  async openOvenFile(
    this: ProductionWorkspace,
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file === undefined) return;
    const generation = ++this.generation;
    this.update({ notice: filesText().checkingRoute });
    try {
      const source = await readOvenRunFile(file);
      if (!this.mounted || generation !== this.generation) return;
      if (source.ok) this.showOven(source.value);
      else this.update({ notice: source.error });
    } catch (error) {
      if (this.mounted && generation === this.generation)
        this.update({ notice: message(error) });
    }
  },

  async openDefinition(
    this: ProductionWorkspace,
    scenarioId: string,
  ): Promise<void> {
    const connection = this.props.connection;
    if (
      connection.kind !== "workspace" ||
      this.props.session.openingDefinition ||
      this.props.session.savingDefinition
    )
      return;
    const id = scenarioId.trim();
    if (id === "") return;
    const generation = ++this.generation;
    this.props.playback.pause();
    this.update({
      openingDefinition: true,
      notice: filesText().opening,
    });
    try {
      const opened = await readProductionScenario(
        connection.organisationId,
        id,
      );
      if (opened.kind !== "ready") throw new Error(opened.message);
      const definition = opened.definition;
      if (definition.route === "oven-rack") {
        const source = await prepareOvenDefinition(definition);
        if (!this.mounted || generation !== this.generation) return;
        if (source.ok) this.showOven(source.value);
        else this.update({ notice: source.error });
        return;
      }
      const plan = await compileProductionDraft(
        definition.settings,
        definition.assignments,
        definition.variant,
        definition,
        definition.manualTasks,
        definition.sourceFingerprint,
      );
      if (!this.mounted || generation !== this.generation) return;
      this.update({
        draft: definition.assignments,
        manualTasks: definition.manualTasks,
        presentation: definition.presentation,
        draftVariant: definition.variant,
        draftName: definition.name,
        draftNote: definition.note,
        identity: { kind: "saved", definition },
        sourceProcedure: opened.procedure,
        preview: readyProduction(plan, this.props.layout),
        notice: filesText().opened(definition.name),
      });
    } catch (error) {
      if (this.mounted && generation === this.generation)
        this.update({
          notice: filesText().unchanged(message(error)),
        });
    } finally {
      if (this.mounted && generation === this.generation)
        this.update({ openingDefinition: false });
    }
  },

  async saveDefinition(this: ProductionWorkspace): Promise<void> {
    const { connection } = this.props;
    const procedure =
      this.props.session.sourceProcedure ?? this.props.procedure;
    const preview = this.props.session.preview;
    const { identity, draftName, draftNote, draftVariant, draft } =
      this.props.session;
    if (
      connection.kind !== "workspace" ||
      !connection.canManage ||
      procedure === null ||
      this.props.session.savingDefinition ||
      this.props.session.openingDefinition ||
      identity.kind !== "new" ||
      preview === null
    )
      return;
    if (!settingsMatch(procedure.settings, preview.plan.settings)) {
      this.update({
        notice: filesText().inputsDiffer,
      });
      return;
    }
    const generation = this.generation;
    this.update({
      savingDefinition: true,
      notice: filesText().saving,
    });
    try {
      const sourceFingerprint = await bakeryFingerprint(procedure.revisionKey);
      if (
        this.props.session.sourceProcedure === null &&
        this.props.session.data.kind === "ready" &&
        this.props.session.data.plan.source.kind === "shared" &&
        (procedure.reference.entityId !==
          this.props.session.data.plan.source.definition.procedureId ||
          sourceFingerprint !==
            this.props.session.data.plan.source.definition.sourceFingerprint)
      ) {
        this.update({
          notice: filesText().openSource,
        });
        return;
      }
      const definitionFingerprint = await productionDefinitionFingerprint(
        sourceFingerprint,
        preview.plan.settings,
        draftVariant,
        draft,
        this.props.session.manualTasks,
        { route: "cold-racking" },
      );
      const definition = parseProductionScenario({
        id: identity.id,
        name: draftName.trim(),
        note: draftNote.trim(),
        procedureId: procedure.reference.entityId,
        sourceFingerprint,
        definitionFingerprint,
        settings: preview.plan.settings,
        variant: draftVariant,
        assignments: draft,
        manualTasks: this.props.session.manualTasks,
        presentation: this.props.session.presentation,
      });
      if (definition === null) {
        this.update({
          notice: filesText().enterName,
        });
        return;
      }
      if (generation !== this.generation) return;
      const result = await saveProductionScenario(
        connection.organisationId,
        connection.mutate,
        definition,
      );
      if (!this.mounted) return;
      switch (result.kind) {
        case "verified": {
          if (
            currentDraft(this.props.session.identity, identity.id) &&
            generation === this.generation
          ) {
            const attached = await attachProductionScenario(
              preview.plan,
              result.definition,
            );
            if (attached.kind === "rejected") throw new Error(attached.message);
            if (!this.mounted) break;
            if (generation !== this.generation) {
              this.update({
                identity: identityAfterSave(
                  this.props.session.identity,
                  identity.id,
                  false,
                ),
                notice: filesText().savedNewer(definition.name, definition.id),
              });
              break;
            }
            const active = this.props.session.data;
            if (
              active.kind === "ready" &&
              active.plan.fingerprint === preview.plan.fingerprint
            ) {
              const current = await attachProductionScenario(
                active.plan,
                result.definition,
              );
              if (current.kind === "rejected") throw new Error(current.message);
              if (!this.mounted) break;
              if (generation !== this.generation) {
                this.update({
                  identity: identityAfterSave(
                    this.props.session.identity,
                    identity.id,
                    false,
                  ),
                  notice: filesText().savedNewer(
                    definition.name,
                    definition.id,
                  ),
                });
                break;
              }
              this.update({
                data: readyProduction(current.plan, this.props.layout),
              });
            }
            this.update({
              identity: { kind: "saved", definition: result.definition },
              preview: readyProduction(attached.plan, this.props.layout),
              notice: filesText().verified(definition.name, definition.id),
            });
          } else {
            this.update({
              identity: identityAfterSave(
                this.props.session.identity,
                identity.id,
                false,
              ),
              notice: filesText().verifiedNewer(definition.name, definition.id),
            });
          }
          break;
        }
        case "saved-readback-failed":
        case "outcome-unknown":
          this.update({
            identity: identityAfterSave(
              this.props.session.identity,
              identity.id,
              generation === this.generation,
            ),
            notice: result.message,
          });
          break;
        case "failed-before-save":
          this.update({ notice: result.message });
          break;
      }
    } catch (error) {
      if (this.mounted)
        this.update({
          identity: identityAfterSave(
            this.props.session.identity,
            identity.id,
            generation === this.generation,
          ),
          notice: message(error),
        });
    } finally {
      if (this.mounted) this.update({ savingDefinition: false });
    }
  },
};
