import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import type {
  HostRequest,
  HostView,
  RecoveryView,
  CompiledScenario,
} from "@kiji-kinetics/production-simulation";
import type { Variant } from "@kiji-kinetics/type-utils";
import { seconds } from "./oven-logistics";
import { ReviewedControl } from "./reviewed-control";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/** The words of physical recovery. Ids of tasks, resources and stores stay. */
const MESSAGES = defineMessages({
  en: {
    chooseStorage: "Choose a declared carrier storage location.",
    chooseHandling:
      "Choose a handling time from 0.002 to 300 seconds on the 2 ms clock.",
    chooseDestination: (product: string) =>
      `Choose a rejected-output destination for ${product}.`,
    chooseLocation: "Choose the location where the worker removes the carrier.",
    invalid: "Invalid recovery.",
    chooseResource: "Choose a declared recovery resource.",
    state: (
      task: string,
      kind: string,
      phase: string,
      resource: string,
      storage: string,
    ) =>
      `${task}: ${kind}, ${phase}. Resource ${resource}; destination ${storage}.`,
    unavailable: (task: string) =>
      `Recovery bindings for ${task} are unavailable in this retained build.`,
    review: (task: string) => `Review recovery for ${task}`,
    failed: (task: string) =>
      `The recovery of ${task} failed before the carrier left the cell. Start the recovery again.`,
    remove: (carrier: string) =>
      `Remove ${carrier}, reject its contents, and return the arm from its failed state. Handling time is an explicit assumption.`,
    form: (task: string) => `Recovery for ${task}`,
    resource: "Recovery resource",
    location: "Worker recovery location",
    locationNote:
      "The location applies when a worker performs recovery. The engine checks travel and available capacity.",
    destination: "Recovered carrier destination",
    handling: "Recovery handling seconds",
    reviewButton: "Review recovery",
    label: "Physical recovery controls",
    title: "Physical recovery",
    recover: (task: string, resource: string, storage: string, at: string) =>
      `Recover ${task} with ${resource}. Move its carrier to ${storage} after ${at} seconds of handling.`,
    reject:
      "Reject all held contents at the selected reporting destinations. Keep the failed order and its evidence. Admitted recovery resumes execution.",
    confirm: "Confirm physical recovery",
    edit: "Edit recovery",
    rejected: (product: string) => `Rejected ${product} destination`,
  },
  ja: {
    chooseStorage: "登録済みの容器の保管場所を選んでください。",
    chooseHandling:
      "取り扱い時間を0.002〜300秒の範囲で、2 msの単位で選んでください。",
    chooseDestination: (product) =>
      `不合格の${product}の行き先を選んでください。`,
    chooseLocation: "作業者が容器を取り出す場所を選んでください。",
    invalid: "復旧の内容が正しくありません。",
    chooseResource: "登録済みの復旧の担当を選んでください。",
    state: (task, kind, phase, resource, storage) =>
      `${task}: ${kind}、${phase}。担当 ${resource}、行き先 ${storage}。`,
    unavailable: (task) =>
      `この保存済みビルドでは、${task}の復旧の割り当てを利用できません。`,
    review: (task) => `${task}の復旧を確認`,
    failed: (task) =>
      `${task}の復旧は、容器がセルから出る前に失敗しました。もう一度復旧を始めてください。`,
    remove: (carrier) =>
      `${carrier}を取り出して中身を不合格にし、アームを故障の状態から戻します。取り扱い時間は明示した仮定です。`,
    form: (task) => `${task}の復旧`,
    resource: "復旧の担当",
    location: "作業者が復旧する場所",
    locationNote:
      "この場所は作業者が復旧するときに使います。移動と空き容量はエンジンが確認します。",
    destination: "復旧した容器の行き先",
    handling: "復旧の取り扱い時間(秒)",
    reviewButton: "復旧を確認",
    label: "現場での復旧の操作",
    title: "現場での復旧",
    recover: (task, resource, storage, at) =>
      `${resource}で${task}を復旧します。${at}秒の取り扱いの後、容器を${storage}に移します。`,
    reject:
      "保持している中身はすべて、選んだ報告先で不合格にします。失敗した注文とその記録は残します。受け付けた復旧で実行を再開します。",
    confirm: "現場での復旧を確定",
    edit: "復旧を編集",
    rejected: (product) => `不合格の${product}の行き先`,
  },
});

export type ReviewedRecovery = Variant<
  HostRequest,
  "recover" | "recover-with-worker"
> &
  Readonly<{ expectedControlRevision: number }>;
/** A failure that a person can recover: a new one, or a failed recovery. */
type RequiredRecovery = Variant<
  RecoveryView,
  "recovery-required" | "recovery-failed"
>;
type Props = Readonly<{
  scenario: CompiledScenario;
  view: HostView;
  enabled: boolean;
  apply(command: ReviewedRecovery): void;
}>;
export class ProductionRecoveryControls extends ReviewedControl<
  ReviewedRecovery,
  Props
> {
  private review(
    task: RequiredRecovery,
    event: React.FormEvent<HTMLFormElement>,
  ): void {
    event.preventDefault();
    if (task.contents.kind !== "available") return;
    const messages = MESSAGES[portalLanguage()];
    try {
      const fields = new FormData(event.currentTarget);
      const resource = recoveryResource(
        this.props.scenario,
        fields.get("resource"),
      );
      const storage = fields.get("storage");
      if (
        typeof storage !== "string" ||
        !recoveryStores(this.props.scenario).includes(storage)
      )
        throw new Error(messages.chooseStorage);
      const rawHandling = fields.get("handling");
      const handling =
        typeof rawHandling === "string" ? Number(rawHandling) * 1e6 : NaN;
      if (
        !Number.isSafeInteger(handling) ||
        handling <= 0 ||
        handling > 300e6 ||
        handling % 2000 !== 0
      )
        throw new Error(messages.chooseHandling);
      const reports = [];
      for (const product of task.contents.products) {
        const destination = fields.get(`report:${product.product}`);
        if (
          typeof destination !== "string" ||
          !product.destinations.includes(destination)
        )
          throw new Error(messages.chooseDestination(product.product));
        reports.push({ product: product.product, destination });
      }
      let command: ReviewedRecovery;
      if (resource.kind === "worker") {
        const location = fields.get("location");
        if (
          typeof location !== "string" ||
          !recoveryLocations(this.props.scenario).includes(location)
        )
          throw new Error(messages.chooseLocation);
        command = {
          kind: "recover-with-worker",
          commandId: crypto.randomUUID(),
          expectedControlRevision: this.props.view.controlRevision,
          task: task.task,
          resource: resource.id,
          storage,
          handling,
          evidence: "assumed",
          reports,
          location,
        };
      } else
        command = {
          kind: "recover",
          commandId: crypto.randomUUID(),
          expectedControlRevision: this.props.view.controlRevision,
          task: task.task,
          resource: resource.id,
          storage,
          handling,
          evidence: "assumed",
          reports,
        };
      this.setReview({ kind: "reviewing", command });
    } catch (error) {
      this.failed(error, messages.invalid);
    }
  }

  private row(task: RecoveryView): React.ReactNode {
    const messages = MESSAGES[portalLanguage()];
    if (
      task.kind === "recovering" ||
      (task.kind === "recovery-failed" && task.contents.kind !== "available")
    )
      return (
        <p key={task.task}>
          {messages.state(
            task.task,
            task.kind,
            task.phase,
            task.resource,
            task.storage,
          )}
        </p>
      );
    if (task.contents.kind === "unavailable")
      return <p key={task.task}>{messages.unavailable(task.task)}</p>;
    const resources = recoveryResources(this.props.scenario);
    const locations = recoveryLocations(this.props.scenario);
    const stores = recoveryStores(this.props.scenario);
    return (
      <section key={task.task} aria-label={messages.review(task.task)}>
        <h4>{messages.review(task.task)}</h4>
        {task.kind === "recovery-failed" && <p>{messages.failed(task.task)}</p>}
        <p>{messages.remove(task.contents.carrier)}</p>
        <form
          aria-label={messages.form(task.task)}
          onSubmit={this.review.bind(this, task)}
        >
          <label>
            {messages.resource}
            <Select.Root
              name="resource"
              required
              items={recoveryItems(resources)}
              defaultValue={resources[0] ?? null}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{resources.map(recoveryOption)}</Select.Popup>
            </Select.Root>
          </label>
          <label>
            {messages.location}
            <Select.Root
              name="location"
              items={recoveryItems(locations)}
              defaultValue={locations[0] ?? null}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{locations.map(recoveryOption)}</Select.Popup>
            </Select.Root>
          </label>
          <p>{messages.locationNote}</p>
          <label>
            {messages.destination}
            <Select.Root
              name="storage"
              required
              items={recoveryItems(stores)}
              defaultValue={stores[0] ?? null}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{stores.map(recoveryOption)}</Select.Popup>
            </Select.Root>
          </label>
          <label>
            {messages.handling}
            <input
              name="handling"
              type="number"
              required
              min="0.002"
              max="300"
              step="0.002"
              defaultValue="30"
            />
          </label>
          {task.contents.products.map(recoveryProductField)}
          <button disabled={!this.props.enabled}>
            {messages.reviewButton}
          </button>
        </form>
      </section>
    );
  }

  render(): React.ReactNode {
    if (this.props.view.recoveries.length === 0) return null;
    const messages = MESSAGES[portalLanguage()];
    return (
      <section aria-label={messages.label}>
        <h3>{messages.title}</h3>
        {this.state.review.kind === "editing" ? (
          <>
            {this.state.review.message && (
              <p role="status">{this.state.review.message}</p>
            )}
            {this.props.view.recoveries.map(this.row.bind(this))}
          </>
        ) : (
          <>
            <p>
              {messages.recover(
                this.state.review.command.task,
                this.state.review.command.resource,
                this.state.review.command.storage,
                seconds(this.state.review.command.handling),
              )}
            </p>
            <p>{messages.reject}</p>
            <button
              disabled={
                !this.props.enabled || !this.current(this.state.review.command)
              }
              onClick={this.confirm.bind(this)}
            >
              {messages.confirm}
            </button>
            <button onClick={this.edit.bind(this)}>{messages.edit}</button>
          </>
        )}
      </section>
    );
  }
}
function recoveryResource(scenario: CompiledScenario, id: unknown) {
  for (const resource of scenario.resources)
    if (resource.id === id && resource.kind !== "batch") return resource;
  throw new Error(MESSAGES[portalLanguage()].chooseResource);
}
function recoveryStores(scenario: CompiledScenario): string[] {
  const stores = [];
  const batchStores = new Set<string>();
  for (const resource of scenario.resources)
    if (resource.kind === "batch") batchStores.add(resource.storage);
  for (const storage of scenario.storages)
    if (
      storage.cell === null &&
      storage.capacity.kind === "carriers" &&
      !batchStores.has(storage.id)
    )
      stores.push(storage.id);
  return stores;
}
function recoveryLocations(scenario: CompiledScenario): string[] {
  const locations = new Set<string>();
  for (const resource of scenario.resources) {
    if (resource.kind !== "worker") continue;
    locations.add(resource.initialLocation);
    for (const route of resource.travel) {
      locations.add(route.from);
      locations.add(route.to);
    }
  }
  return [...locations];
}
function recoveryResources(scenario: CompiledScenario): string[] {
  const resources = [];
  for (const resource of scenario.resources)
    if (resource.kind !== "batch") resources.push(resource.id);
  return resources;
}
function recoveryItems(
  values: readonly string[],
): Readonly<{ value: string; label: string }>[] {
  return values.map((value) => ({ value, label: value }));
}
function recoveryOption(value: string): React.ReactNode {
  return (
    <Select.Item key={value} value={value}>
      {value}
    </Select.Item>
  );
}
function recoveryProductField(
  product: Readonly<{ product: string; destinations: readonly string[] }>,
): React.ReactNode {
  return (
    <label key={product.product}>
      {MESSAGES[portalLanguage()].rejected(product.product)}
      <Select.Root
        name={`report:${product.product}`}
        required
        items={recoveryItems(product.destinations)}
        defaultValue={product.destinations[0] ?? null}
      >
        <Select.Trigger>
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>{product.destinations.map(recoveryOption)}</Select.Popup>
      </Select.Root>
    </label>
  );
}
