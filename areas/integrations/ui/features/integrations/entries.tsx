import type { ClaudeConnectionState } from "./claude-connection";
import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import {
  TypeSafeConnectionPanel,
  type TypeSafeConnectionState,
} from "./typesafe-connection";
import { workspacePagePath } from "@kiji-kinetics/ui/route";
import {
  PROVIDER_PRESENTATION,
  providerDescription,
  type Provider,
} from "@kiji-kinetics/area-integrations-contract/ui/integration-catalogue";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  onePasswordStatusLabel,
  type OnePasswordStatus,
} from "../vault/onepassword-status";
import { renderIntegrationAccounts } from "./accounts";
import {
  AI_ACCOUNT_MESSAGES,
  AI_SOURCES,
  aiAccountRailStatus,
  aiSourceState,
  type AiConnections,
} from "./ai-account";
import { renderCommerceSystemCard } from "./commerce-system";
import { GmailIntegrationPanel } from "./gmail";
import { InferenceIntegrationPanel } from "./inference";
import { SlackReasoningEffortPanel } from "./slack-reasoning-effort";
import {
  type IntegrationEntry,
  type IntegrationRailStatus,
  typesafeConnectionStatus,
} from "./integrations-page";
import {
  OnePasswordIntegrationPanel,
  integrationAccountIsConnected,
  isActiveIntegrationAccount,
  isAirtableAccount,
  isDropboxAccount,
  isGmailAccount,
  isGoogleDriveAccount,
  isNotionAccount,
  isShopifyAccount,
  isSlackAccount,
  isSquareAccount,
  isStripeAccount,
  isWhatsAppAccount,
  mutationBlocked,
  mutationFeedbackMessage,
  providerConnectionBusy,
  renderCommerceConfigurationFeedback,
  renderMutationFeedback,
  renderShopifyCommerceChoice,
  whatsappConnectionActionState,
} from "./settings-support";
import type { IntegrationAccount } from "@kiji-kinetics/control-api/portal/settings";
import type { IntegrationsPageProps } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import {
  FileStorageIntegrationPanel,
  IntegrationSetup,
  ProviderConnectButton,
  providerAttemptDiagnostics,
} from "./setup";
import {
  SlackSetup,
  renderSlackConnectAction,
  renderSlackFirstConnection,
} from "./slack";
import { InstalledAgentsWhatsAppPanel } from "./whatsapp";
import { INTEGRATIONS_MESSAGES } from "./integrations-messages";

const MESSAGES = defineMessages({
  en: {
    typesafeDescription: "Helps agents find records that belong together.",
    aiAccountDescription: "Choose the AI that runs your agents.",
    onePasswordDescription: "Keep agent logins in your own 1Password vault.",
    loadingOnePassword: "Loading 1Password…",
    checkoutDescription: "Your built-in products, stock and orders.",
    exportTools: "Export tools (optional)",
    exportToolsDetail:
      "Add these only if you ship goods to other countries. They add an export agent, a shipment list and views for export documents.",
    addExportTools: "Add export tools",
    chooseCommerceSystem: "Choose a commerce system",
    checkoutStartsWithDemo:
      "Kiji Checkout starts with a demo café and patisserie catalogue. You can edit or replace its sample products and orders.",
    setUpCheckout: "Set up Kiji Checkout",
    connectAnotherShopifyStore: "Connect another Shopify store",
    shopifyAddress: "Your Shopify address",
    connectAnotherNotionWorkspace: "Connect another Notion workspace",
    komojuDescription: "Take konbini, bank transfer and Japanese app payments.",
    komojuNeedsCheckout:
      "KOMOJU takes payments for Kiji Checkout. Set up Kiji Checkout first.",
    komojuOwnerConnects:
      "An owner or an admin connects the shop's KOMOJU account.",
    unableToCheck: "Unable to check",
  },
  ja: {
    typesafeDescription:
      "関連するレコードをエージェントが見つけられるようにします。",
    aiAccountDescription: "エージェントを動かす AI を選びます。",
    onePasswordDescription:
      "エージェントのログイン情報を、ご自身の 1Password の保管庫に保存します。",
    loadingOnePassword: "1Password を読み込んでいます…",
    checkoutDescription: "内蔵の商品、在庫、注文です。",
    exportTools: "輸出ツール（任意）",
    exportToolsDetail:
      "海外に商品を発送する場合だけ追加してください。輸出エージェント、出荷リスト、輸出書類のビューを追加します。",
    addExportTools: "輸出ツールを追加",
    chooseCommerceSystem: "販売システムを選ぶ",
    checkoutStartsWithDemo:
      "Kiji Checkout には、カフェとパティスリーのデモ用カタログが入っています。サンプルの商品と注文は編集や置き換えができます。",
    setUpCheckout: "Kiji Checkout を設定する",
    connectAnotherShopifyStore: "別の Shopify ストアを接続",
    shopifyAddress: "Shopify のアドレス",
    connectAnotherNotionWorkspace: "別の Notion ワークスペースを接続",
    komojuDescription:
      "コンビニ払い、銀行振込、国内のアプリ決済を受け付けます。",
    komojuNeedsCheckout:
      "KOMOJU は Kiji Checkout の決済を受け付けます。先に Kiji Checkout を設定してください。",
    komojuOwnerConnects:
      "お店の KOMOJU アカウントは、オーナーまたは管理者が接続します。",
    unableToCheck: "確認できません",
  },
});

type EntryMessages = (typeof MESSAGES)["en"];

export function buildIntegrationEntries(
  props: IntegrationsPageProps,
  claudeState: ClaudeConnectionState,
  setClaudeState: React.Dispatch<React.SetStateAction<ClaudeConnectionState>>,
  typesafeState: TypeSafeConnectionState,
  setTypeSafeState: React.Dispatch<
    React.SetStateAction<TypeSafeConnectionState>
  >,
  onePassword: OnePasswordStatus,
): readonly IntegrationEntry[] {
  return integrationEntries(
    props,
    claudeState,
    setClaudeState,
    typesafeState,
    setTypeSafeState,
    onePassword,
  ).filter(
    (entry) =>
      entry.id !== "whatsapp" ||
      props.whatsappConfigurationKnown === false ||
      props.whatsapp.applicationConfigured ||
      props.whatsapp.accounts.length > 0 ||
      entry.accounts.length > 0,
  );
}

function integrationEntries(
  props: IntegrationsPageProps,
  claudeState: ClaudeConnectionState,
  setClaudeState: React.Dispatch<React.SetStateAction<ClaudeConnectionState>>,
  typesafeState: TypeSafeConnectionState,
  setTypeSafeState: React.Dispatch<
    React.SetStateAction<TypeSafeConnectionState>
  >,
  onePassword: OnePasswordStatus,
): readonly IntegrationEntry[] {
  const language = portalLanguage();
  const messages = MESSAGES[language];
  const shared = INTEGRATIONS_MESSAGES[language];
  const app = providerEntryText.bind(null, language);
  const shopify = props.accounts.filter(isShopifyAccount);
  const stripe = props.accounts.filter(isStripeAccount);
  const square = props.accounts.filter(isSquareAccount);
  const slack = props.accounts.filter(isSlackAccount);
  const airtable = props.accounts.filter(isAirtableAccount);
  const gmail = props.accounts.filter(isGmailAccount);
  const dropbox = props.accounts.filter(isDropboxAccount);
  const googleDrive = props.accounts.filter(isGoogleDriveAccount);
  const notion = props.accounts.filter(isNotionAccount);
  const whatsapp = props.accounts.filter(isWhatsAppAccount);
  const whatsappConnectionAction = whatsappConnectionActionState(
    props.mutations,
    props.pendingAuthorization,
    props.feedback,
  );
  const activeShopify = shopify.filter(isActiveIntegrationAccount);
  const activeSlack = slack.filter(isActiveIntegrationAccount);
  const shopifyError = mutationFeedbackMessage(props.feedback, {
    kind: "connect_provider",
    provider: "shopify",
  });
  const accountList = renderIntegrationAccounts.bind(null);
  const list = (accounts: readonly IntegrationAccount[]): React.ReactNode =>
    accounts.length === 0 ? null : (
      <div className="account-list">
        {accountList(
          accounts,
          props.credentialInventory,
          props.actions,
          props.mutations,
          props.pendingAuthorization,
          props.pendingConfirm,
          props.requestConfirm,
          props.canManage,
          props.feedback,
        )}
      </div>
    );

  const aiConnections: AiConnections = {
    selected: props.inferenceSelection.kind,
    chatgpt: props.codexConnection,
    claude: claudeState,
  };

  return [
    {
      id: "typesafe",
      label: "TypeSafe AI",
      description: messages.typesafeDescription,
      optional: true,
      tile: "typesafe",
      accounts: [],
      connected:
        typesafeState.kind === "ready" &&
        typesafeState.configuration.connection.kind === "connected",
      status: typesafeConnectionStatus(typesafeState, props.canManage),
      panel: (
        <TypeSafeConnectionPanel
          key={props.organisationId}
          organisationId={props.organisationId}
          canManage={props.canManage}
          state={typesafeState}
          setState={setTypeSafeState}
        />
      ),
    },
    {
      id: "codex",
      label: AI_ACCOUNT_MESSAGES[language].aiAccount,
      description: messages.aiAccountDescription,
      tile: AI_SOURCES[props.inferenceSelection.kind].tile,
      panelShowsMarks: true,
      accounts: [],
      connected:
        aiSourceState(props.inferenceSelection.kind, aiConnections) === "ready",
      status: aiAccountRailStatus(aiConnections),
      panel: (
        <InferenceIntegrationPanel
          key={props.inferenceSelection.kind}
          claudeState={claudeState}
          setClaudeState={setClaudeState}
          organisationId={props.organisationId}
          connection={props.codexConnection}
          selection={props.inferenceSelection}
          canManage={props.canManage}
          canConnect={props.canConnectCodex}
          busy={mutationBlocked(props.mutations, { kind: "codex_connection" })}
          selectionBusy={mutationBlocked(props.mutations, {
            kind: "inference_selection",
          })}
          actions={props.actions}
          feedback={props.feedback}
        />
      ),
    },
    {
      id: "onepassword",
      label: "1Password",
      description: messages.onePasswordDescription,
      tile: "onepassword",
      accounts: [],
      connected:
        onePassword.state.kind === "ready" &&
        onePassword.state.store.kind === "onepassword",
      status: props.canManage
        ? onePasswordStatusLabel(onePassword.state)
        : { kind: "idle", label: shared.adminsOnly },
      // The panel lists items through 1Password, so it loads only when the
      // card opens.
      panel: (
        <React.Suspense fallback={<p>{messages.loadingOnePassword}</p>}>
          <OnePasswordIntegrationPanel
            key={props.organisationId}
            organisationId={props.organisationId}
            canManage={props.canManage}
            vaultHref={workspacePagePath(
              props.organisationHandle,
              props.workspaceHandle,
              "vault",
            )}
            onChanged={() => void onePassword.reload()}
          />
        </React.Suspense>
      ),
    },
    {
      id: "commerce",
      label: "Kiji Checkout",
      description: messages.checkoutDescription,
      tile: "builtin_commerce",
      accounts: [],
      connected: props.commerceSystem !== null,
      panel: (
        <>
          {renderCommerceSystemCard(
            props.commerceSystem,
            props.actions.syncCommerceSystem,
            mutationBlocked(props.mutations, { kind: "sync_commerce" }),
            props.canManage,
            props.commerceSyncProblem,
          )}
          {props.canManage &&
          props.commerceSystem?.kind === "builtin_commerce" ? (
            <IntegrationSetup title={messages.exportTools}>
              <p className="notice-text">{messages.exportToolsDetail}</p>
              <div className="connection-actions">
                <Button
                  onClick={props.actions.publishExportCoordination}
                  disabled={mutationBlocked(props.mutations, {
                    kind: "provision_commerce",
                  })}
                >
                  {messages.addExportTools}
                </Button>
              </div>
              {renderCommerceConfigurationFeedback(props.feedback)}
            </IntegrationSetup>
          ) : null}
          {/* A chosen system offers no change here, so the choice shows only
              while no system is chosen. */}
          {props.canManage && props.commerceSystem === null ? (
            <IntegrationSetup title={messages.chooseCommerceSystem}>
              <p className="notice-text">{messages.checkoutStartsWithDemo}</p>
              <div className="connection-actions">
                <Button
                  variant="primary"
                  onClick={props.actions.setupBuiltInCommerce}
                  disabled={mutationBlocked(props.mutations, {
                    kind: "provision_commerce",
                  })}
                >
                  {messages.setUpCheckout}
                </Button>
                {activeShopify.map(
                  renderShopifyCommerceChoice.bind(
                    null,
                    props.actions.selectShopifyCommerce,
                    props.mutations,
                  ),
                )}
              </div>
              {renderCommerceConfigurationFeedback(props.feedback)}
            </IntegrationSetup>
          ) : null}
        </>
      ),
    },
    {
      id: "shopify",
      ...app("shopify"),
      accounts: shopify,
      connected: shopify.some(integrationAccountIsConnected),
      panel: (
        <>
          {list(shopify)}
          {props.canManage ? (
            <IntegrationSetup
              title={
                shopify.length === 0
                  ? null
                  : messages.connectAnotherShopifyStore
              }
            >
              <form
                className="provider-connect"
                onSubmit={props.actions.connectShopify}
                noValidate
              >
                <label>
                  <span>{messages.shopifyAddress}</span>
                  <input
                    name="shopDomain"
                    placeholder="your-store.myshopify.com"
                    required
                    aria-invalid={shopifyError === null ? undefined : true}
                    aria-describedby={
                      shopifyError === null ? undefined : "shopify-store-error"
                    }
                  />
                </label>
                <Button
                  type="submit"
                  variant="primary"
                  aria-label={shared.connectAppInPopup("Shopify")}
                  disabled={providerConnectionBusy(
                    props.mutations,
                    props.pendingAuthorization,
                    "shopify",
                  )}
                >
                  {shared.connectApp("Shopify")}
                </Button>
                {shopifyError === null ? null : (
                  <p
                    id="shopify-store-error"
                    className="error-text"
                    role="alert"
                  >
                    {shopifyError}
                  </p>
                )}
              </form>
            </IntegrationSetup>
          ) : null}
        </>
      ),
    },
    {
      id: "stripe",
      ...app("stripe"),
      accounts: stripe,
      connected: stripe.some(integrationAccountIsConnected),
      panel: (
        <>
          {list(stripe)}
          {props.canManage &&
          props.commerceSystem?.kind === "builtin_commerce" ? (
            // One section: the shop's payments. A new account is the main
            // path; an owner who already uses Stripe connects it instead.
            <IntegrationSetup title={null}>
              <props.stripeSetup
                organisationId={props.organisationId}
                connectExisting={
                  stripe.some(integrationAccountIsConnected)
                    ? null
                    : props.actions.connectStripe
                }
                connectBusy={providerConnectionBusy(
                  props.mutations,
                  props.pendingAuthorization,
                  "stripe",
                )}
                connectFeedback={renderMutationFeedback(props.feedback, {
                  kind: "connect_provider",
                  provider: "stripe",
                })}
              />
            </IntegrationSetup>
          ) : props.canManage ? (
            <IntegrationSetup title={null}>
              <div className="connection-actions">
                <Button
                  variant="primary"
                  aria-label={shared.connectAppInPopup("Stripe")}
                  onClick={props.actions.connectStripe}
                  disabled={providerConnectionBusy(
                    props.mutations,
                    props.pendingAuthorization,
                    "stripe",
                  )}
                >
                  {shared.connectApp("Stripe")}
                </Button>
                {renderMutationFeedback(props.feedback, {
                  kind: "connect_provider",
                  provider: "stripe",
                })}
              </div>
            </IntegrationSetup>
          ) : null}
        </>
      ),
    },
    {
      // The shop's own KOMOJU account (Plan 98). It is not a Pantry
      // integration account: Kiji Checkout keeps its keys.
      id: "komoju",
      label: "KOMOJU",
      description: messages.komojuDescription,
      optional: true,
      tile: "generic",
      accounts: [],
      connected: false,
      panel:
        props.commerceSystem?.kind !== "builtin_commerce" ? (
          <p className="field-hint">{messages.komojuNeedsCheckout}</p>
        ) : props.canManage ? (
          <IntegrationSetup title={null}>
            <props.komojuSetup organisationId={props.organisationId} />
          </IntegrationSetup>
        ) : (
          <p className="field-hint">{messages.komojuOwnerConnects}</p>
        ),
    },
    {
      id: "square",
      ...app("square"),
      accounts: square,
      connected: square.some(integrationAccountIsConnected),
      panel: (
        <>
          {list(square)}
          {props.canManage ? (
            <IntegrationSetup
              title={
                square.length === 0
                  ? null
                  : shared.connectAnotherAccount("Square")
              }
            >
              <div className="connection-actions">
                <Button
                  variant="primary"
                  aria-label={shared.connectAppInPopup("Square")}
                  onClick={props.actions.connectSquare}
                  disabled={providerConnectionBusy(
                    props.mutations,
                    props.pendingAuthorization,
                    "square",
                  )}
                >
                  {shared.connectApp("Square")}
                </Button>
                {renderMutationFeedback(props.feedback, {
                  kind: "connect_provider",
                  provider: "square",
                })}
              </div>
            </IntegrationSetup>
          ) : null}
        </>
      ),
    },
    {
      id: "slack",
      ...app("slack"),
      accounts: slack,
      connected: slack.some(integrationAccountIsConnected),
      // Before a workspace is connected the panel offers the connection. After
      // that the channel is the task, so it comes first and adding another
      // workspace comes last.
      panel: (
        <>
          {slack.length === 0 ? renderSlackFirstConnection(props) : null}
          <SlackSetup
            defaults={props.setupDefaults}
            accounts={activeSlack}
            connecting={providerConnectionBusy(
              props.mutations,
              props.pendingAuthorization,
              "slack",
            )}
            destinations={props.destinations}
            routing={props.slackRouting}
            organisationName={props.organisationHandle}
            setupFeedback={props.setupFeedback}
            organisationIsActive={props.organisationIsActive}
            canManage={props.canManage}
            mutations={props.mutations}
            actions={props.actions}
            mutationFeedback={props.feedback}
          />
          {slack.length === 0 ? null : (
            <SlackReasoningEffortPanel
              organisationId={props.organisationId}
              source={props.inferenceSelection.kind}
              canManage={props.canManage}
            />
          )}
          {list(slack)}
          {slack.length === 0 ? null : renderSlackConnectAction(props)}
        </>
      ),
    },
    {
      id: "airtable",
      ...app("airtable"),
      accounts: airtable,
      connected: airtable.some(integrationAccountIsConnected),
      panel: (
        <>
          {list(airtable)}
          {props.canManage ? (
            <IntegrationSetup
              title={
                airtable.length === 0
                  ? null
                  : shared.connectAnotherAccount("Airtable")
              }
            >
              <ProviderConnectButton
                provider="airtable"
                onClick={props.actions.connectAirtable}
                busy={providerConnectionBusy(
                  props.mutations,
                  props.pendingAuthorization,
                  "airtable",
                )}
                feedback={props.feedback}
              />
            </IntegrationSetup>
          ) : null}
        </>
      ),
    },
    {
      id: "gmail",
      ...app("gmail"),
      accounts: gmail,
      connected: gmail.some(integrationAccountIsConnected),
      panel: (
        <GmailIntegrationPanel
          accounts={gmail}
          selectedAccountId={props.initialAccountId ?? null}
          agentMailboxes={props.agentMailboxes}
          emailReplies={props.emailReplies}
          emailOperational={props.emailOperational}
          installations={props.mailboxInstallations}
          canManage={props.canManage}
          mutations={props.mutations}
          pendingAuthorization={props.pendingAuthorization}
          pendingConfirm={props.pendingConfirm}
          requestConfirm={props.requestConfirm}
          lastAttempt={providerAttemptDiagnostics(props.supportDiagnostics, [
            "gmail",
          ])}
          actions={props.actions}
          feedback={props.feedback}
        />
      ),
    },
    {
      id: "dropbox",
      ...app("dropbox"),
      accounts: dropbox,
      connected: dropbox.some(integrationAccountIsConnected),
      panel: (
        <FileStorageIntegrationPanel
          provider="dropbox"
          accounts={dropbox}
          accountList={list}
          canManage={props.canManage}
          mutations={props.mutations}
          pendingAuthorization={props.pendingAuthorization}
          lastAttempt={providerAttemptDiagnostics(props.supportDiagnostics, [
            "dropbox",
          ])}
          actions={props.actions}
          feedback={props.feedback}
        />
      ),
    },
    {
      id: "google_drive",
      ...app("google_drive"),
      accounts: googleDrive,
      connected: googleDrive.some(integrationAccountIsConnected),
      panel: (
        <FileStorageIntegrationPanel
          provider="google_drive"
          accounts={googleDrive}
          accountList={list}
          canManage={props.canManage}
          mutations={props.mutations}
          pendingAuthorization={props.pendingAuthorization}
          lastAttempt={providerAttemptDiagnostics(props.supportDiagnostics, [
            "google_drive",
          ])}
          actions={props.actions}
          feedback={props.feedback}
        />
      ),
    },
    {
      id: "whatsapp",
      ...app("whatsapp"),
      accounts: whatsapp,
      connected: whatsapp.some(integrationAccountIsConnected),
      status: whatsappIntegrationStatus(
        messages,
        props.whatsappConfigurationKnown,
        whatsapp,
      ),
      panel: (
        <>
          <InstalledAgentsWhatsAppPanel
            surface={props.whatsapp}
            agents={props.mailboxInstallations}
            inferenceSelection={props.inferenceSelection}
            connectionAction={whatsappConnectionAction}
            lastAttempt={providerAttemptDiagnostics(props.supportDiagnostics, [
              "whatsapp",
            ])}
            canManage={props.canManage}
            actions={props.whatsappActions}
          />
        </>
      ),
    },
    {
      id: "notion",
      ...app("notion"),
      accounts: notion,
      connected: notion.some(integrationAccountIsConnected),
      panel: (
        <>
          {list(notion)}
          {props.canManage ? (
            <IntegrationSetup
              title={
                notion.length === 0
                  ? null
                  : messages.connectAnotherNotionWorkspace
              }
            >
              <ProviderConnectButton
                provider="notion"
                onClick={props.actions.connectNotion}
                busy={providerConnectionBusy(
                  props.mutations,
                  props.pendingAuthorization,
                  "notion",
                )}
                feedback={props.feedback}
              />
            </IntegrationSetup>
          ) : null}
        </>
      ),
    },
  ];
}

function whatsappIntegrationStatus(
  messages: EntryMessages,
  configurationKnown: boolean | undefined,
  accounts: readonly IntegrationAccount[],
): IntegrationRailStatus | undefined {
  return configurationKnown === false && accounts.length === 0
    ? { kind: "attention", label: messages.unableToCheck }
    : undefined;
}

/** The name, the card text and the mark of a provider's entry. */
function providerEntryText(
  language: Language,
  provider: Provider,
): Pick<IntegrationEntry, "label" | "description" | "tile"> {
  const presentation = PROVIDER_PRESENTATION[provider];
  return {
    label: presentation.label,
    description: providerDescription(provider, language),
    tile: presentation.tile,
  };
}
