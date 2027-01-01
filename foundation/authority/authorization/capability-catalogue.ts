import type {
  CapabilityDefinition,
  CapabilityProviderDependency,
} from "@kiji-kinetics/contracts";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";

const capabilityText = CAPABILITY_TEXTS.text;

export const CAPABILITY_KEYS = {
  contextCaseRead: "context.case.read",
  caseContextCollectionMetadataRead:
    "context.case_context_collection_metadata.read",
  integrationDiscoveryRead: "integration.discovery.read",
  fileRead: "file.read",
  messageAttachmentInspect: "message.attachment.inspect",
  messageLinkRead: "message.link.read",
  emailMailboxRead: "email.mailbox.read",
  emailReplyPropose: "email.reply.propose",
  emailOperationalPropose: "email.operational.propose",
  slackMessagePropose: "slack.message.propose",
  whatsappSupportRead: "whatsapp.support.read",
  whatsappSupportReplySend: "whatsapp.support.reply.send",
  commerceEntityPlaneContext: "commerce.entity_plane.context",
  commerceEntityRead: "commerce.entity.read",
  commerceProductDescriptionDraftEdit:
    "commerce.product_description_draft.edit",
  marketingEmailDraftEdit: "marketing.email_draft.edit",
  channelAgentControl: "inbox.channel_agent.control",
  inboxConversationHandle: "inbox.conversation.handle",
  agentTestRun: "brain.agent_test.run",
  relatedCaseReview: "context.related_case.review",
  inboxMailReplySend: "inbox.mail_reply.send",
  commerceMenuDraftRead: "commerce.menu_draft.read",
  commerceMenuDraftEdit: "commerce.menu_draft.edit",
  commerceProductionPlanEdit: "commerce.production_plan.edit",
  commerceOrderQueueAdvance: "commerce.order_queue.advance",
  commerceSoldOutMark: "commerce.sold_out.mark",
  commerceCounterSaleTake: "commerce.counter_sale.take",
  commerceCounterSaleRefund: "commerce.counter_sale.refund",
  commerceCounterTerminalChange: "commerce.counter_terminal.change",
  googleProfileChange: "integration.google_profile.change",
  integrationAccountChange: "integration.account.change",
  slackRoutingChange: "integration.slack.change",
  aiModelSelect: "integration.ai_model.select",
  commerceOrderAheadManage: "commerce.order_ahead.manage",
  commerceDiscountManage: "commerce.discount.manage",
  commerceProductPriceChange: "commerce.product_price.change",
  commerceProductChange: "commerce.product.change",
  commerceCheckoutProfileChange: "commerce.checkout_profile.change",
  commerceDeliveryScheduleManage: "commerce.delivery_schedule.manage",
  commerceShopLocationManage: "commerce.shop_location.manage",
  commerceRecipeSave: "commerce.recipe.save",
  commerceCostsExport: "commerce.costs.export",
  commerceSupplyCostSave: "commerce.supply_cost.save",
  commerceSupplierCreate: "commerce.supplier.create",
  commerceStockChange: "commerce.stock.change",
  commerceProductionRequestAdvance: "commerce.production_request.advance",
  commercePurchasingManage: "commerce.purchasing.manage",
  commerceStockRequestChange: "commerce.stock_request.change",
  commerceWorkflowCanvasMove: "commerce.workflow_canvas.move",
  commerceActionPropose: "commerce.action.propose",
  commerceCatalogPublish: "commerce.catalog.publish",
  commerceCatalogUpdateDescription: "commerce.catalog.update_description",
  commerceOrderCancel: "commerce.order.cancel",
  commerceFulfillmentAttachTracking: "commerce.fulfillment.attach_tracking",
  commerceOfferAdjustPrice: "commerce.offer.adjust_price",
  commerceEntityPatch: "commerce.entity.patch",
  commerceRelationshipCreate: "commerce.relationship.create",
  commerceRelationshipDelete: "commerce.relationship.delete",
  commerceRelationshipReplace: "commerce.relationship.replace",
  commerceListEntryAdd: "commerce.list_entry.add",
  commerceListEntryPatch: "commerce.list_entry.patch",
  commerceListEntryRemove: "commerce.list_entry.remove",
  commerceSavedViewPublish: "commerce.saved_view.publish",
  commerceSupplierPayoutRead: "commerce.supplier_payout.read",
  commerceSupplierPayoutPropose: "commerce.supplier_payout.propose",
  commerceSupplierPayoutSubmit: "commerce.supplier_payout.submit",
  commerceSupplierDestinationPropose: "commerce.supplier_destination.propose",
  commerceSupplierDestinationActivate: "commerce.supplier_destination.activate",
  workspaceQuery: "workspace.query",
  voiceTranscription: "voice.transcription",
  deviceRead: "device.read",
  deviceResume: "device.resume",
  devicePause: "device.pause",
  deviceChange: "device.change",
  deviceCameraCapture: "device.camera.capture",
  recipeWorkflowRead: "commerce.recipe_workflow.read",
  recipeWorkflowPropose: "commerce.recipe_workflow.propose",
  deviceCameraRead: "device.camera.read",
  jevFeaturesRead: "jev.features.read",
  jevFeaturesManage: "jev.features.manage",
  billingAccountRead: "billing.account.read",
  billingAccountManage: "billing.account.manage",
  organisationLogoChange: "organisation.logo.change",
  organisationMemberManage: "organisation.member.manage",
  organisationManage: "organisation.settings.manage",
  organisationAccessManage: "organisation.access.manage",
  organisationAgentManage: "organisation.agent.manage",
  bakeRead: "kitchen.bake.read",
  bakePropose: "kitchen.bake.propose",
  bakeRunPause: "kitchen.bake_run.pause",
  bakeRunControl: "kitchen.bake_run.control",
  bakeAuthorityChange: "kitchen.bake_authority.change",
  kitchenScheduleRun: "kitchen.schedule.run",
  shopHoursPropose: "organisation.shop_hours.propose",
  booksLedgerRead: "books.ledger.read",
  booksEntryReverse: "books.entry.reverse",
  booksEntryPropose: "books.entry.propose",
  booksEntryPost: "books.entry.post",
  booksSettingsChange: "books.settings.change",
  booksPayoutsPost: "books.payouts.post",
  booksBillsPay: "books.bills.pay",
  booksMonthClose: "books.month.close",
  booksYearClose: "books.year.close",
  rosterSave: "cafe.roster.save",
  shopDayClose: "cafe.shop_day.close",
  kitchenScenarioRead: "kitchen.scenario.read",
  kitchenProductWorkflowEdit: "kitchen.product_workflow.edit",
  kitchenScenarioRun: "kitchen.scenario.run",
  kitchenScenarioEdit: "kitchen.scenario.edit",
  kitchenPhysicsRun: "kitchen.physics.run",
  portalPagesRead: "portal.pages.read",
  chatManage: "chat.manage",
  chatShare: "chat.share",
  projectManage: "project.manage",
  memberPreferencesSet: "member.preferences.set",
} as const;

export const WHATSAPP_SUPPORT_ACTIVE_CASES_SCOPE = "active_cases";
export const EMAIL_MAILBOX_RESOURCE_SCOPE = "mailbox";
export const EMAIL_OPERATIONAL_RESOURCE_SCOPE = "operational";
export const SLACK_MESSAGE_RESOURCE_SCOPE = "channel_message";

export type ActiveCapabilityId =
  (typeof CAPABILITY_KEYS)[keyof typeof CAPABILITY_KEYS];

type CapabilitySeed = Omit<
  CapabilityDefinition,
  "capabilityId" | "capabilityVersion"
>;

const NONE: CapabilityProviderDependency = { kind: "none" };
const BUILTIN_COMMERCE: CapabilityProviderDependency = {
  kind: "commerce_system",
  systems: ["builtin_commerce"],
};
const CONNECTED_FILES: CapabilityProviderDependency = {
  kind: "provider",
  providers: ["google_drive"],
};
const WHATSAPP: CapabilityProviderDependency = {
  kind: "provider",
  providers: ["whatsapp"],
};
const GMAIL: CapabilityProviderDependency = {
  kind: "provider",
  providers: ["gmail"],
};
const SLACK: CapabilityProviderDependency = {
  kind: "provider",
  providers: ["slack"],
};

const CAPABILITY_SEEDS = {
  [CAPABILITY_KEYS.contextCaseRead]: {
    label: capabilityText("Read Case context"),
    description: capabilityText(
      "View accepted Case context available to the current authority.",
    ),
    category: "context",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.caseContextCollectionMetadataRead]: {
    label: capabilityText("Read context collection metadata"),
    description: capabilityText(
      "View authorized related-Case references and relationship metadata without source content.",
    ),
    category: "context",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.integrationDiscoveryRead]: {
    label: capabilityText("Discover connected integrations"),
    description: capabilityText(
      "View bounded connection metadata and the data classes readable by the current authority.",
    ),
    category: "context",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.fileRead]: {
    label: capabilityText("Read connected files"),
    description: capabilityText(
      "Read approved files from an exact connected account and file or folder scope.",
    ),
    category: "customer_data",
    risk: "read",
    target: "file_resource",
    providerDependency: CONNECTED_FILES,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.messageAttachmentInspect]: {
    label: capabilityText("Inspect a message attachment"),
    description: capabilityText(
      "Read bounded text or technical metadata from a file attached to the current message, after re-verifying its digest.",
    ),
    category: "customer_data",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.messageLinkRead]: {
    label: capabilityText("Read a public link from a message"),
    description: capabilityText(
      "Fetch a bounded, credential-free read of one public HTTP(S) link carried by the current message. Private and metadata destinations are refused.",
    ),
    category: "external_data",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.emailMailboxRead]: {
    label: capabilityText("Read a connected mailbox"),
    description: capabilityText(
      "Search and read a bounded page of messages from an exact connected Gmail mailbox.",
    ),
    category: "customer_data",
    risk: "read",
    target: "provider_resource",
    providerDependency: GMAIL,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.emailReplyPropose]: {
    label: capabilityText("Propose an email reply"),
    description: capabilityText(
      "Create a visible Gmail reply draft for an exact message and queue it for human approval.",
    ),
    category: "customer_data",
    risk: "propose",
    target: "provider_resource",
    providerDependency: GMAIL,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.emailOperationalPropose]: {
    label: capabilityText("Propose an operational email"),
    description: capabilityText(
      "Prepare one plain-text email to an exact Customer or Supplier contact for human approval.",
    ),
    category: "customer_data",
    risk: "propose",
    target: "provider_resource",
    providerDependency: GMAIL,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.slackMessagePropose]: {
    label: capabilityText("Draft a Slack message"),
    description: capabilityText(
      "Prepare one plain-text message for a connected Slack channel. A person sends it from the chat card.",
    ),
    category: "customer_data",
    risk: "propose",
    target: "provider_resource",
    providerDependency: SLACK,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.whatsappSupportRead]: {
    label: capabilityText("Read active WhatsApp support Cases"),
    description: capabilityText(
      "Read bounded active WhatsApp support messages from an exact connected phone-number account.",
    ),
    category: "customer_data",
    risk: "read",
    target: "provider_resource",
    providerDependency: WHATSAPP,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.whatsappSupportReplySend]: {
    label: capabilityText("Send WhatsApp support replies"),
    description: capabilityText(
      "Send an exact requester-authorized reply to an active WhatsApp support Case.",
    ),
    category: "customer_data",
    risk: "external_effect",
    target: "provider_resource",
    providerDependency: WHATSAPP,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.commerceEntityPlaneContext]: {
    label: capabilityText("Read the commerce data of the shop"),
    description: capabilityText(
      "Read the scoped commerce graph assembled for an agent.",
    ),
    category: "commerce",
    risk: "read",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.commerceEntityRead]: {
    label: capabilityText("Read commerce records"),
    description: capabilityText(
      "Read commerce records within an exact commerce-read scope.",
    ),
    category: "commerce",
    risk: "read",
    target: "commerce_read",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.commerceProductDescriptionDraftEdit]: {
    label: capabilityText("Edit a product description draft"),
    description: capabilityText(
      "Replace exact passages in the shared description draft of a product, and take such a change back. This changes no product.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceMenuDraftRead]: {
    label: capabilityText("Read the shared menu draft"),
    description: capabilityText(
      "Read the current shared menu, its item positions and document revision, and the drafts of its screen boards.",
    ),
    category: "commerce",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.commerceMenuDraftEdit]: {
    label: capabilityText("Edit the shared menu draft"),
    description: capabilityText(
      "Change the shared menu's title, sections and items, and the drafts of its screen boards. It can also ask to publish a board or the menu: the person who asked confirms a board, and an owner or an admin decides the menu. A price change is a separate right.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceOrderQueueAdvance]: {
    label: capabilityText("Move orders through the shop's order queue"),
    description: capabilityText(
      "Start an order, mark it ready and hand it over, as staff do on the order queue page. Start and Ready normally run immediately. Hand-over needs confirmation. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceCounterSaleTake]: {
    label: capabilityText("Take sales at the counter"),
    description: capabilityText(
      "Ring up a sale at the counter, record its cash, check or cancel its card payment and print its receipt, as staff do on the Register. A person confirms each step on a card: no sale opens, no drawer opens and no paper prints before that. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceCounterSaleRefund]: {
    label: capabilityText("Refund counter sales in cash"),
    description: capabilityText(
      "Record that the shop gives the whole amount of a paid counter sale back in cash from the drawer. An owner or admin confirms each refund on a card. It sends no money to a card. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceCounterTerminalChange]: {
    label: capabilityText("Change the card terminal of a counter"),
    description: capabilityText(
      "Let a test device of the Square sandbox or the Square app on a tablet take the cards of a counter, and stop the terminal of a counter, as staff do on Counters & payments. An admin or owner confirms each change. Operators can request a stop. This takes no payment and pairs no Square Terminal. A person enters the pairing code.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.googleProfileChange]: {
    label: capabilityText("Change the Google profile connection"),
    description: capabilityText(
      "Choose which location of the connected Google Business Profile the shop compares with, and end the connection, as an admin does in the Google Maps section of the Menu Designer page. A person confirms each change on a card. It changes nothing on Google, and it starts no connection: a person signs in with Google on the page. Only for a person who may do this on the page.",
    ),
    category: "external_data",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.integrationAccountChange]: {
    label: capabilityText("Change a connected account"),
    description: capabilityText(
      "Turn off or remove a connected account such as Square, Slack, Gmail, Google Drive or WhatsApp, choose the main account of a service, and read the contents of a Slack or Square account again, as an admin does on the Integrations page. A person confirms each change on a card. It connects no account and reads no key: a person signs in on the page. Only for a person who may do this on the page.",
    ),
    category: "external_data",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.slackRoutingChange]: {
    label: capabilityText("Change how Slack reaches the shop"),
    description: capabilityText(
      "Add a Slack channel to the shop, choose how long the model thinks for an answer in Slack, and choose which organisation answers the direct messages of the person who asks, as on the Integrations page. A person confirms each change on a card. It posts nothing in Slack. Only for a person who may do this on the page.",
    ),
    category: "external_data",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.aiModelSelect]: {
    label: capabilityText("Choose the AI model that answers"),
    description: capabilityText(
      "Choose which connected AI account answers for the shop: ChatGPT, Claude or Kiji AI, as an admin does on the Integrations page. A person confirms each change on a card. It connects no account and takes no key: a person does that on the page. Only for a person who may do this on the page.",
    ),
    category: "agent_operations",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceSoldOutMark]: {
    label: capabilityText("Mark menu items sold out today"),
    description: capabilityText(
      "Mark a menu item sold out until the shop's next midnight, or clear the mark, as staff do on the order queue page, and record a customer who asked for a sold-out item. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceOrderAheadManage]: {
    label: capabilityText("Change the order-ahead settings"),
    description: capabilityText(
      "Turn order ahead on or off, change its days, slots and cut-off, or pause it until the shop's next midnight, as a person does on the Menu items sheet. The person who asked confirms a change of the settings on a card. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceDiscountManage]: {
    label: capabilityText("Make and turn off discounts"),
    description: capabilityText(
      "Make a discount code or an automatic discount, or turn one off, as an admin does on the Discounts page. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceProductPriceChange]: {
    label: capabilityText("Change the price of a product"),
    description: capabilityText(
      "Change the price that buyers pay for one product or one menu item, or set a deal on a menu item. An owner or an admin decides each price on a card, and staff can ask for the price of a menu item. It changes no cost, no discount and no order that exists.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceProductChange]: {
    label: capabilityText("Change the products of the shop"),
    description: capabilityText(
      "Change the name or the description of a product, archive or restore it, delete it, or put its photos in another order, as an owner or admin does on the Products page. The person who asked confirms a new text on a card, and an owner or admin confirms an archive, a restore and a delete. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceCheckoutProfileChange]: {
    label: capabilityText("Prepare checkout profiles of the shop"),
    description: capabilityText(
      "Make a draft of a checkout profile, change the draft, or retire a published profile that no storefront uses, as an owner or admin does on the Checkout page. A draft has no effect on a buyer, and it never publishes or activates a profile: a person does that on the Checkout page. An owner or admin confirms a retirement on a card. It reads and changes no key of a payment account. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceDeliveryScheduleManage]: {
    label: capabilityText("Change the days that the shop ships"),
    description: capabilityText(
      "Turn delivery dates on or off, or change the preparation days, the cut-off, the ship days and the limits, as an admin does on the Orders page. The person who asked confirms each change on a card. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceShopLocationManage]: {
    label: capabilityText("Change the location of the shop"),
    description: capabilityText(
      "Set or remove the address and the map position that buyers see on the order page of a pickup order, as an admin does on the Hours & roster page. The person who asked confirms each change on a card. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceRecipeSave]: {
    label: capabilityText("Create and edit recipes"),
    description: capabilityText(
      "Add a recipe, or save a new revision of one, as staff do on the Recipes page. Earlier production keeps its revision. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceCostsExport]: {
    label: capabilityText("Export costs to Google Sheets"),
    description: capabilityText(
      "Replace the linked spreadsheet tabs with saved costs. Only admins and owners can choose the spreadsheet or change automatic exports. Operators need this grant on the page and in chat.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceSupplyCostSave]: {
    label: capabilityText("Save supplier pack prices and cost plan"),
    description: capabilityText(
      "Save a stock item's supplier pack price, unit or 7-day bulk tier, or save fixed daily labor, rent and Mon-Sun product unit plans, as staff do on the Costs & margins page. Pull edits from the linked Google Sheet into the draft. Choose a market price for a stock item. It moves no stock, changes no menu prices and pays nothing. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceSupplierCreate]: {
    label: capabilityText("Add suppliers"),
    description: capabilityText(
      "Add a supplier to the supplier directory, or set a supplier's invoice registration number (T-number), as staff do on the Suppliers page. It gives no bank details and pays nothing. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceStockChange]: {
    label: capabilityText("Receive, count and adjust stock"),
    description: capabilityText(
      "Record a delivery, a count, or waste, damage and a correction of stock, as staff do on the Stock page. The person who asked confirms each change on a card. It moves no money. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceProductionRequestAdvance]: {
    label: capabilityText("Accept, schedule and complete production requests"),
    description: capabilityText(
      "Accept or schedule individual production requests immediately. In chat, review and confirm a whole plan or confirm completion. This does not change stock or give purchasing access.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commercePurchasingManage]: {
    label: capabilityText("Manage purchasing"),
    description: capabilityText(
      "Record and update supplier orders, refresh the purchase list and maintain suppliers. An admin or owner with this grant can set up purchasing. This grant applies on the page and in chat. It does not send orders or authorize payments.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceStockRequestChange]: {
    label: capabilityText("Request production"),
    description: capabilityText(
      "Ask the kitchen to make a product or set up production requests. This does not give purchasing access.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.deviceRead]: {
    label: capabilityText("Read shop devices"),
    description: capabilityText(
      "Read the shop's gateways and kitchen devices: if each one can take the next task, its connection, its health and its current work.",
    ),
    category: "commerce",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.recipeWorkflowRead]: {
    label: capabilityText("Read recipe workflows"),
    description: capabilityText(
      "Read a recipe's applied workflow in Kitchen: its steps, arrows, revision, the findings of its last run and the proposals that wait for a person.",
    ),
    category: "commerce",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.kitchenScheduleRun]: {
    label: capabilityText("Run a Kitchen schedule"),
    description: capabilityText(
      "Run a Kitchen recipe or workflow schedule on the server using stored physics operation summaries, without an open browser page. Native tasks with no stored summary use declared durations and are marked not verified.",
    ),
    category: "commerce",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.kitchenScenarioRead]: {
    label: capabilityText("Read Kitchen scenarios and layouts"),
    description: capabilityText(
      "Read Kitchen product-workflow bindings, custom floor layouts and saved customer scenarios for this Organisation.",
    ),
    category: "commerce",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.kitchenProductWorkflowEdit]: {
    label: capabilityText("Set Kitchen product-workflow bindings"),
    description: capabilityText(
      "Bind or unbind a shop inventory item at a location to an applied Kitchen recipe workflow. Restricted to owners and administrators.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.kitchenScenarioRun]: {
    label: capabilityText("Run analytics-informed Kitchen scenarios"),
    description: capabilityText(
      "Compile and run Tier-1 Kitchen scenarios and multi-variant sweeps from Kiji Pantry sales, stock, waste and Plan 106 sell-out analytics without mutating live stock or orders.",
    ),
    category: "commerce",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.kitchenScenarioEdit]: {
    label: capabilityText("Save Kitchen scenarios and floor layouts"),
    description: capabilityText(
      "Save, delete and restore the floor layouts and the scenarios of the kitchen simulator. Each member reads them, and the person who asked confirms a save or a delete on a card. The real shop does not change.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.recipeWorkflowPropose]: {
    label: capabilityText("Propose a recipe workflow change"),
    description: capabilityText(
      "Store a proposed change to a recipe's workflow for an owner or administrator to approve. It changes nothing that a person or a run uses until they approve it.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.deviceResume]: {
    label: capabilityText("Resume a paused device"),
    description: capabilityText(
      "Clear a pause after a person confirms the device. Restrictions and unresolved task results still block new work.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.devicePause]: {
    label: capabilityText("Pause work on a shop device"),
    description: capabilityText(
      "Stop new work on one kitchen device and ask its gateway to pause, as staff do on the Devices page. It is not an emergency stop. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.deviceChange]: {
    label: capabilityText("Change shop devices"),
    description: capabilityText(
      "Restrict, rename, move, confirm or remove a gateway or a kitchen device, set the limits of a sensor, and change the alert times and the camera switch, as staff do on the Devices page. A person confirms each change on a card. It sends no motion command. Only for a person who may do this on the page.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.deviceCameraCapture]: {
    label: capabilityText("Ask a camera for a snapshot"),
    description: capabilityText(
      "Ask one shop camera for one still image, as a person does on the Devices page. The person who asked confirms it on a card, and sees the image on the Devices page. The image never reaches a model. Only for a person who may see camera snapshots.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.deviceCameraRead]: {
    label: capabilityText("See camera snapshots"),
    description: capabilityText(
      "See when a shop camera took a still image. A person with this access sees the image on the Devices page. An agent reads only the time and the reason, and the image never reaches a model.",
    ),
    category: "commerce",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.jevFeaturesRead]: {
    label: capabilityText("Read the Jev settings"),
    description: capabilityText(
      "Read who pays for Jev, if its key works, each Jev switch and the mailboxes that Jev sorts, as on the Settings › Jev page.",
    ),
    category: "agent_operations",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.jevFeaturesManage]: {
    label: capabilityText("Change the Jev settings"),
    description: capabilityText(
      "Turn a Jev switch on or off, and turn the paid use of Jev on or off with its monthly limit, as on the Settings › Jev page. An admin decides a switch and the owner decides the paid use. A person confirms each change on a card, because a switch that is on sends new data to TypeSafe and paid use costs money. Only for a person who may do this on the page.",
    ),
    category: "agent_operations",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.billingAccountRead]: {
    label: capabilityText("Read the billing state"),
    description: capabilityText(
      "Read the plan, the payment state, the free and paid Jev use of the month and the spending limit, as on the Settings › Billing page. Only for the owner or an admin. It shows no card.",
    ),
    category: "agent_operations",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.billingAccountManage]: {
    label: capabilityText("Buy credits for Kiji AI"),
    description: capabilityText(
      "Buy credits for Kiji AI on the Settings › Billing page. The owner can always do this. Give it to an admin who must buy credits too. The plan and the card stay with the owner. An agent has no tool for it.",
    ),
    category: "agent_operations",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.shopHoursPropose]: {
    label: capabilityText("Propose a change of the shop hours"),
    description: capabilityText(
      "Propose new hours for one date, such as a holiday, or for one weekday. The person who asked confirms the exact hours on a card. The QR order page and the device alerts then use them.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.booksLedgerRead]: {
    label: capabilityText("Read the books"),
    description: capabilityText(
      "Read the books of the shop, as on the Books page: the trial balance of a month, the ledger of an account and the entries of a month or of a source. Only for an admin or the owner; an operator reads only the bank or card lines that Sous Chef asked them about.",
    ),
    category: "agent_operations",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.booksEntryPropose]: {
    label: capabilityText("Put an expense in the books for a check"),
    description: capabilityText(
      "Put an expense of the shop in the books from the words of the person who asked, as a row that waits on the Books page. It posts nothing: an admin or the owner checks the row and confirms it. For an operator, an admin or the owner.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.booksEntryPost]: {
    label: capabilityText("Propose an entry of the books"),
    description: capabilityText(
      "Propose an entry of the books, as on the Books page: a manual entry, an expense with no receipt, a supplier's bill with no file, the fee of a provider's payout or the stock of a month end. An admin or the owner who asked confirms it on a card; then the entry posts. A posted entry never changes: a reversal corrects it.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.booksEntryReverse]: {
    label: capabilityText("Propose the reversal of an entry of the books"),
    description: capabilityText(
      "Propose the reversal of one entry of the books, as on the Books page. An admin or the owner confirms it on a card. The books get a new entry with each line on the other side; the first entry stays.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.booksSettingsChange]: {
    label: capabilityText("Propose a change of a setting of the books"),
    description: capabilityText(
      "Propose a change of a setting of the books, as on the Books page, such as the amount under which a receipt posts by itself. An admin or the owner confirms it on a card.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.booksPayoutsPost]: {
    label: capabilityText("Propose the post of the payouts of a month"),
    description: capabilityText(
      "Propose the post of the payouts that a payment provider sent to the bank in a month, as on the Books page. An admin or the owner confirms it on a card. Each payout becomes one entry: the bank, the fees and the sales that it pays out.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.booksBillsPay]: {
    label: capabilityText("Propose the payment of supplier bills"),
    description: capabilityText(
      "Propose the payment of open bills of one supplier, as Pay on the Accounts sheet of the Books page: from the drawer, the safe or a bank account, with the date and a transfer fee. An admin or the owner confirms it on a card. One entry posts, and the bills are paid.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.booksMonthClose]: {
    label: capabilityText("Close a month of the books"),
    description: capabilityText(
      "Close a month of the books that has ended, as on the Close sheet of the Books page, when each check of the close passes: the opening entry, a close of each day, no row that waits, the drawer and the count of the safe. The close posts the entries of the month close, and a closed month never opens again. When a check fails, nothing changes. Only for an admin or the owner.",
    ),
    category: "agent_operations",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.booksYearClose]: {
    label: capabilityText("Propose the close of a business year"),
    description: capabilityText(
      "Propose the close of a business year of the books that has ended, as on the Year sheet of the Books page, with the net income and the total assets of its statements. An admin or the owner confirms it on a card. The year closes only when each month is closed, no row waits, and the person accepted each item of its checks. Pantry files no return.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.rosterSave]: {
    label: capabilityText("Change the roster"),
    description: capabilityText(
      "Add, change or remove the shift of one person on one date, and add, rename or archive a person of the roster, as on the Hours & roster page. The person who asked confirms a change of the people on a card. Only for an operator, an admin or the owner who asked.",
    ),
    category: "agent_operations",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.shopDayClose]: {
    label: capabilityText("Propose the close of the day"),
    description: capabilityText(
      "Propose the close of the shop's day with the cash that the person counted, on a card that a person confirms. An operator, an admin or the owner who asked confirms it; then the day closes, as on the Close the day sheet.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.organisationLogoChange]: {
    label: capabilityText("Change a logo"),
    description: capabilityText(
      "Set the logo of the organisation or of one of its workspaces from an image that the person attached in the chat, as the owner does on the Organisations page. Only for the owner.",
    ),
    category: "agent_operations",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.organisationMemberManage]: {
    label: capabilityText("Propose a change of the members"),
    description: capabilityText(
      "Propose the role of a member, the removal of a member, an invitation to the shop, or the end of an invitation, as an admin does on the Organisation settings. A person confirms each step: a change of a role or of the members needs a passkey or a new Google sign-in. Only for an admin or the owner who asked.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.organisationManage]: {
    label: capabilityText("Propose a change of the organisation"),
    description: capabilityText(
      "Propose the name of the organisation, its archive, its deletion, or the removal of a logo, as on the Organisations page. A person confirms each step: an archive or a deletion needs a passkey or a new Google sign-in. Only for an admin or the owner who asked.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.organisationAccessManage]: {
    label: capabilityText("Propose a change of the access"),
    description: capabilityText(
      "Propose who may do what in the shop, the access defaults, or the AI limits of a run, as an admin does on the Access page. A person confirms each change: a change of the access needs a passkey or a new Google sign-in. Only for an admin or the owner who asked.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.organisationAgentManage]: {
    label: capabilityText("Propose a change of the agents"),
    description: capabilityText(
      "Propose an area of work, a skill, an agent or its schedule, the event that starts an agent, its token limit, or a run of an agent, as an admin does on the Agents page. A person confirms each step: a new permission of an agent needs a passkey or a new Google sign-in. Only for an admin or the owner who asked.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.bakeRead]: {
    label: capabilityText("Read bake proposals"),
    description: capabilityText(
      "Read the stock level of each fresh product on the Bakes page in Kitchen, and the bake proposals that a fall of the counter stock opened, with their decisions.",
    ),
    category: "commerce",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.bakePropose]: {
    label: capabilityText("Propose a bake or a stock level"),
    description: capabilityText(
      "Propose a bake run of a fresh product, which an operator, an admin or the owner approves or rejects, or propose a stock level, which an admin confirms. The agent cannot approve a bake.",
    ),
    category: "commerce",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.kitchenPhysicsRun]: {
    label: capabilityText("Verify Kitchen physics on the server"),
    description: capabilityText(
      "Start, read and cancel a server MuJoCo job that runs a Kitchen schedule with real robot cells and no open page, for an operator, an admin or the owner who asked. A job uses the container seconds of the workspace, inside its monthly limit, and stores verified physics summaries that every member's schedule runs read. It changes no stock, order or device.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.chatManage]: {
    label: capabilityText("Keep the chats in order"),
    description: capabilityText(
      "Rename, pin, archive, move, branch or delete a Portal chat of the person who asked, and set, pause, resume, clear or complete its goal. A person confirms a goal, a branch and a delete on a card. The agent reaches only a chat that this person can open.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.chatShare]: {
    label: capabilityText("Share a chat or a project"),
    description: capabilityText(
      "Share a Portal chat with the members of a shared project, share a project with other members of the shop, or change the members of a project. The person who asked confirms each step on a card that names who can read it.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.projectManage]: {
    label: capabilityText("Create and change projects"),
    description: capabilityText(
      "Create, edit or delete a project of the person who asked, choose the default project, or move a Case to another project. A person confirms each change of a project on a card. The agent reaches only a project that this person can open.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.memberPreferencesSet]: {
    label: capabilityText("Change the display of the person who asked"),
    description: capabilityText(
      "Change the language, the light or dark mode or the theme of Pantry for the person who asked. It changes nothing for other people, and each change has an Undo.",
    ),
    category: "agent_operations",
    risk: "propose",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.portalPagesRead]: {
    label: capabilityText("Read the pages of the person who asked"),
    description: capabilityText(
      "Read what the pages of the Portal show to the person who asked, for example what waits for a person, the members or the work of the other agents. Each page keeps its lowest role, so a page for an admin stays closed to the other roles. A read changes nothing and never returns a secret.",
    ),
    category: "agent_operations",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.bakeRunPause]: {
    label: capabilityText("Pause a bake run"),
    description: capabilityText(
      "Pause an approved bake run for an operator, an admin or the owner who asked: no next task goes to a cobot, and the run's cobots pause. The agent cannot approve, dispatch or settle.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.bakeRunControl]: {
    label: capabilityText("Resume or stop a bake run"),
    description: capabilityText(
      "Resume a paused bake run or stop a bake run for good, as staff do on the Bakes page. The operator, the admin or the owner who asked confirms each step on a card: machines move after a resume. The agent cannot approve, dispatch or settle.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.bakeAuthorityChange]: {
    label: capabilityText("Let approved bakes start the devices"),
    description: capabilityText(
      "Let an approved bake start the oven and the cobots of a kitchen, or put the kitchen back in shadow mode. An admin or the owner confirms the start of devices with a passkey or a Google sign-in.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceProductionPlanEdit]: {
    label: capabilityText("Plan production in the shared plan"),
    description: capabilityText(
      "Change quantities in the shared production draft. Accepting the plan requires production request access.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceWorkflowCanvasMove]: {
    label: capabilityText("Move a workflow canvas object"),
    description: capabilityText(
      "Change one existing workflow object's shared position within the canvas bounds.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.marketingEmailDraftEdit]: {
    label: capabilityText("Edit the shared email draft"),
    description: capabilityText(
      "Read the organisation's shared email draft and replace exact passages in it. This sends no email.",
    ),
    category: "customer_data",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.channelAgentControl]: {
    label: capabilityText("Run the agent of a mailbox or a WhatsApp number"),
    description: capabilityText(
      "Turn the agent of a connected mailbox or WhatsApp number on and off, with the access that it needs, choose the agent and its limits, let a stopped agent work again, look for new mail now, start a mailbox again after its connection broke, and link a mail sender to a supplier, as a person does in the Inbox and on the Integrations page. A person confirms each step on a card, and signs in again to turn an agent on or to change its limits. It removes no connection. Only for a person who may do this on the page.",
    ),
    category: "customer_data",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.inboxConversationHandle]: {
    label: capabilityText(
      "Pause mail rules and hand over WhatsApp conversations",
    ),
    description: capabilityText(
      "Pause and resume the rules that sort the mail of a mailbox, correct the result of a rule for one message, and take over, return to the agent or close a WhatsApp conversation, as a person does in the Inbox. A person confirms each step on a card. It writes no rule, sends no message and reads no mail. Only for a person who may do this on the page.",
    ),
    category: "customer_data",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.agentTestRun]: {
    label: capabilityText("Run a test of the agents"),
    description: capabilityText(
      "Start and cancel a run of an accepted test of the mailbox agent, as a person does on the Tests page. A run answers synthetic messages only: it reads no mailbox and sends nothing. It uses tokens of the mailbox's daily budget, and a person confirms each run on a card. Only for a person who may do this on the page.",
    ),
    category: "agent_operations",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.relatedCaseReview]: {
    label: capabilityText("Reject or detach related Cases"),
    description: capabilityText(
      "Reject a suggested Case or detach an attached Case that Pantry found for the same matter as another Case, as a person does under Related Cases on the Access and data flow page. The mail agent then has less context of that matter, and a person confirms each decision on a card. It attaches no Case: a person confirms a related Case on the page. Only for a person who may do this on the page.",
    ),
    category: "context",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.inboxMailReplySend]: {
    label: capabilityText("Send a reply of a person from a mailbox"),
    description: capabilityText(
      "Send one reply that the person asked for to the sender of a mail thread, from a mailbox that the Organisation connected, as a person does in the Inbox. The person who asked reads the reply on a card and confirms it before it leaves. Only for a person who may send from that mailbox on the page, and only in a chat that has the right to propose replies for that mailbox.",
    ),
    category: "customer_data",
    risk: "external_effect",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceActionPropose]: {
    label: capabilityText("Propose governed commerce actions"),
    description: capabilityText(
      "Prepare a governed commerce action without executing its effect.",
    ),
    category: "commerce",
    risk: "propose",
    target: "provider_resource",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.commerceCatalogPublish]: {
    label: capabilityText("Publish a catalogue listing"),
    description: capabilityText(
      "Publish an approved catalogue listing to its selected sales channel.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "provider_resource",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceCatalogUpdateDescription]: {
    label: capabilityText("Update a product description"),
    description: capabilityText(
      "Apply one approved reviewed description to an exact Kiji Checkout product.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceOrderCancel]: {
    label: capabilityText("Cancel a customer order"),
    description: capabilityText(
      "Cancel an approved customer order at its connected commerce provider.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "provider_resource",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceFulfillmentAttachTracking]: {
    label: capabilityText("Attach fulfillment tracking"),
    description: capabilityText(
      "Attach approved tracking details to a fulfillment.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "provider_resource",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceOfferAdjustPrice]: {
    label: capabilityText("Change a listed price"),
    description: capabilityText(
      "Change the price of one listed offer, within the movement the merchant allowed.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceEntityPatch]: {
    label: capabilityText("Update a commerce record"),
    description: capabilityText(
      "Update approved fields on an exact commerce record.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceRelationshipCreate]: {
    label: capabilityText("Create a commerce relationship"),
    description: capabilityText(
      "Connect exact commerce records through an approved relationship.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceRelationshipDelete]: {
    label: capabilityText("Delete a commerce relationship"),
    description: capabilityText(
      "Remove an approved relationship between exact commerce records.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceRelationshipReplace]: {
    label: capabilityText("Replace a commerce relationship endpoint"),
    description: capabilityText(
      "Replace one endpoint of an exact commerce relationship in one governed mutation.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceListEntryAdd]: {
    label: capabilityText("Add a commerce-list entry"),
    description: capabilityText(
      "Add an approved record to an exact commerce list.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceListEntryPatch]: {
    label: capabilityText("Update a commerce-list entry"),
    description: capabilityText(
      "Update approved fields on an exact commerce-list entry.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceListEntryRemove]: {
    label: capabilityText("Remove a commerce-list entry"),
    description: capabilityText(
      "Remove an exact record from an approved commerce list.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceSavedViewPublish]: {
    label: capabilityText("Publish a saved commerce view"),
    description: capabilityText(
      "Publish the current presentation of an exact saved commerce view.",
    ),
    category: "commerce",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.workspaceQuery]: {
    label: capabilityText("Read the agent workspace"),
    description: capabilityText(
      "Query the immutable workspace revision assigned to the agent turn.",
    ),
    category: "agent_operations",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.commerceSupplierPayoutRead]: {
    label: capabilityText("Read supplier payouts"),
    description: capabilityText(
      "Read supplier payables, payouts, and their masked destinations.",
    ),
    category: "payments",
    risk: "read",
    target: "platform",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.commerceSupplierPayoutPropose]: {
    label: capabilityText("Propose a supplier payout"),
    description: capabilityText(
      "Prepare a supplier payout plan for approval without submitting it.",
    ),
    category: "payments",
    risk: "propose",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.commerceSupplierPayoutSubmit]: {
    label: capabilityText("Submit an approved supplier payout"),
    description: capabilityText(
      "Send an approved supplier payout to its certified provider rail.",
    ),
    category: "payments",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "approval_required_disabled",
  },
  [CAPABILITY_KEYS.commerceSupplierDestinationPropose]: {
    label: capabilityText("Propose supplier bank details"),
    description: capabilityText(
      "Record proposed bank details for a supplier without activating them.",
    ),
    category: "payments",
    risk: "propose",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "enabled_disabled",
  },
  [CAPABILITY_KEYS.commerceSupplierDestinationActivate]: {
    label: capabilityText("Activate supplier bank details"),
    description: capabilityText(
      "Put proposed supplier bank details into force as the account payouts reach.",
    ),
    category: "payments",
    risk: "external_effect",
    target: "commerce_command",
    providerDependency: BUILTIN_COMMERCE,
    policyModes: "approval_required_disabled",
  },
  [CAPABILITY_KEYS.voiceTranscription]: {
    label: capabilityText("Transcribe spoken commands"),
    description: capabilityText(
      "Turn a member's spoken command into chat text, on the shop's Mac or on Workers AI.",
    ),
    category: "agent_operations",
    risk: "read",
    target: "platform",
    providerDependency: NONE,
    policyModes: "enabled_disabled",
  },
} satisfies { readonly [K in ActiveCapabilityId]: CapabilitySeed };

export const CAPABILITY_CATALOGUE = compileCapabilityCatalogue(
  buildCapabilityDefinitions(),
);

export function compileCapabilityCatalogue(
  definitions: readonly CapabilityDefinition[],
): readonly CapabilityDefinition[] {
  const keys = new Set<string>();
  for (const definition of definitions) {
    validateDefinition(definition);
    const key = capabilityDefinitionKey(definition);
    if (keys.has(key)) {
      throw new Error(`Duplicate capability catalogue key: ${key}`);
    }
    keys.add(key);
  }
  return Object.freeze([...definitions]);
}

export function capabilityDefinitionById(
  capabilityId: ActiveCapabilityId,
): CapabilityDefinition {
  const definition = findCapability(capabilityId);
  if (definition === undefined)
    throw new Error(`Capability definition is missing: ${capabilityId}`);
  return definition;
}

export function findCapability(
  capabilityId: string,
): CapabilityDefinition | undefined {
  return CAPABILITY_CATALOGUE.find(
    (definition) => definition.capabilityId === capabilityId,
  );
}

function buildCapabilityDefinitions(): CapabilityDefinition[] {
  const definitions: CapabilityDefinition[] = [];
  for (const capabilityId of Object.values(CAPABILITY_KEYS)) {
    definitions.push({
      capabilityId,
      capabilityVersion: 1,
      ...CAPABILITY_SEEDS[capabilityId],
    });
  }
  return definitions;
}

function capabilityDefinitionKey(definition: CapabilityDefinition): string {
  return `${definition.capabilityId}@${definition.capabilityVersion}`;
}

function validateDefinition(definition: CapabilityDefinition): void {
  if (
    !isNonEmptyText(definition.capabilityId) ||
    definition.capabilityVersion < 1
  ) {
    throw new Error("Capability catalogue identity is invalid.");
  }
  if (
    !isNonEmptyText(definition.label) ||
    !isNonEmptyText(definition.description)
  ) {
    throw new Error(
      `Capability presentation is missing: ${definition.capabilityId}`,
    );
  }
  if (
    definition.target === "platform" &&
    definition.providerDependency.kind !== "commerce_system"
  ) {
    if (definition.providerDependency.kind !== "none") {
      throw new Error(
        `Platform capability has a provider dependency: ${definition.capabilityId}`,
      );
    }
    return;
  }
  if (
    definition.target === "commerce_read" ||
    ((definition.target === "platform" ||
      definition.target === "provider_resource" ||
      definition.target === "commerce_command") &&
      definition.providerDependency.kind === "commerce_system")
  ) {
    if (
      definition.providerDependency.kind !== "commerce_system" ||
      definition.providerDependency.systems.length === 0
    ) {
      throw new Error(
        `Commerce capability lacks a commerce-system dependency: ${definition.capabilityId}`,
      );
    }
    const systems = new Set(definition.providerDependency.systems);
    if (systems.size !== definition.providerDependency.systems.length) {
      throw new Error(
        `Capability repeats a commerce-system dependency: ${definition.capabilityId}`,
      );
    }
    return;
  }
  if (
    definition.providerDependency.kind !== "provider" ||
    definition.providerDependency.providers.length === 0
  ) {
    throw new Error(
      `Resource capability lacks a provider dependency: ${definition.capabilityId}`,
    );
  }
  const providers = new Set(definition.providerDependency.providers);
  if (providers.size !== definition.providerDependency.providers.length) {
    throw new Error(
      `Capability repeats a provider dependency: ${definition.capabilityId}`,
    );
  }
}

function isNonEmptyText(value: string): boolean {
  return value.trim().length > 0;
}
