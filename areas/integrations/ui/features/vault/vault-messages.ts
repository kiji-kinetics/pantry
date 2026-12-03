import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";

/**
 * The text of the Vault: the page, its forms, the 1Password storage and the
 * Integrations card. The files of the feature share it, because the page and
 * the card say the same things about 1Password.
 */
export const VAULT_MESSAGES = defineMessages({
  en: {
    tabs: {
      all: "All",
      website_login: "Logins",
      contact_profile: "Contact info",
      api_key: "API keys",
    },
    showItems: "Show items",
    searchVault: "Search Vault",
    searchPlaceholder: "Search names, websites, or usernames",
    loadingVault: "Loading the Vault…",
    loadingKeys: "Loading API keys…",
    loading: "Loading…",
    keysForOwners: "API keys are for owners and admins",
    keysForOwnersDetail:
      "An owner or admin can see which services have a stored key.",
    clearSearch: "Clear search",
    noMatches: "No matching items",
    tryAnotherSearch: "Try another name, website, or username.",
    emptyKeys:
      "When you connect a service with a key in Integrations, it appears here.",
    emptyContacts:
      "Save contact details that agents can use in forms and orders.",
    emptyLogins:
      "Save a login once, and agents can sign in for you. Agents never see a saved password.",
    emptyReadOnly: "An owner or admin can add logins and contact info.",
    emptyTitles: {
      all: "No saved logins or contact info",
      website_login: "No saved logins",
      contact_profile: "No saved contact info",
      api_key: "No stored API keys",
    },
    vaultItems: "Vault items",
    vaultItem: "Vault item",
    addLogin: "Add login",
    editLogin: "Edit login",
    addContact: "Add contact info",
    editContact: "Edit contact info",
    edit: "Edit",
    replaceSignIn: "Replace sign-in",
    manageIntegrations: "Manage integrations",
    manageInIntegrations: "Manage in Integrations",
    loginSaved: "Login saved.",
    signInReplaced: "Sign-in replaced.",
    loginUpdated: "Login updated.",
    contactSaved: "Contact info saved.",
    contactUpdated: "Contact info updated.",
    itemRemovedNamed: (label: string) => `${label} removed.`,
    itemRemoved: "This item was removed.",
    keyNotListed: "This key is no longer listed.",
    keptInOnePassword: "Kept in 1Password.",
    removeLogin: "Remove login…",
    removeContact: "Remove contact info…",
    removeLoginQuestion: "Remove this login?",
    removeContactQuestion: "Remove this contact info?",
    removeLoginConsequence: "Agents can no longer sign in with it.",
    removeContactConsequence: "Agents can no longer use it.",
    removing: "Removing…",
    website: "Website",
    websites: "Websites",
    numberedWebsite: (number: number) =>
      number === 1 ? "Website" : `Website ${number}`,
    noHttpsWebsite:
      "No https website, so agents cannot fill it. Edit it to add one.",
    username: "Username",
    password: "Password",
    savedOn: (date: string) => `Saved ${date}`,
    /** Where a saved login fills in: one host, or the websites listed above. */
    loginSecretNote: (host: string | null) =>
      `Never shown to agents or people. Only filled on ${host ?? "the websites above"}.`,
    contact: {
      fullName: "Full name",
      company: "Company",
      email: "Email",
      phone: "Phone",
      address: "Address",
      taxRegistrationNumber: "Tax or invoice registration number",
    },
    service: "Service",
    type: "Type",
    status: "Status",
    keySecretNote: (service: string) =>
      `Never shown to agents or people. Kiji Pantry uses it only for actions on ${service}.`,
    discardTitle: "Discard unsaved changes?",
    discardDetail: "Your changes will be lost.",
    keepEditing: "Keep editing",
    discardChanges: "Discard changes",
    // The login and contact forms.
    originInvalid:
      "Enter a website that starts with https, such as shop.example.com.",
    originMissing: "Enter the website where agents sign in.",
    usernameMissing: "Enter the username or email.",
    passwordMissing: "Enter the password.",
    removeWebsite: (number: number) => `Remove website ${number}`,
    addWebsite: "Add another website",
    name: "Name",
    nameFromWebsite: "Leave it empty to use the website.",
    usernameOrEmail: "Username or email",
    hidePassword: "Hide password",
    showPassword: "Show password",
    /** The note under a sign-in form: the first host, and if more follow. */
    formSecretNote: (host: string | null, more: boolean) =>
      `Never shown to agents. ${
        host === null
          ? "Only filled on the websites above."
          : `Only filled on ${host}${more ? " and the other websites" : ""}.`
      }`,
    labelMissing: "Enter a name, such as Shop or Head office.",
    fullNameMissing: "Enter the full name.",
    emailInvalid: "Enter an email address, such as name@example.com.",
    line1Missing: "Enter the street address.",
    cityMissing: "Enter the city.",
    countryMissing: "Choose the country.",
    chooseCountry: "Choose a country",
    identity: "Identity",
    contactDetails: "Contact details",
    nameExample: "Such as Shop or Head office.",
    streetAddress: "Street address",
    addressLine2: "Address line 2",
    city: "City",
    region: "State or prefecture",
    postalCode: "Postal code",
    country: "Country",
    taxExample: "Such as T1234567890123.",
    // Where the items live: Kiji Vault or 1Password.
    storedInKijiVault: "Stored in Kiji Vault",
    storedInOnePassword: "Stored in 1Password · ",
    onePasswordSilent:
      "1Password did not answer, so only Kiji Vault items show.",
    manageStorage: "Manage storage",
    connectOnePassword: "Connect 1Password",
    onePasswordNotConnected: "1Password is not connected.",
    createServiceAccount:
      "In 1Password, create a service account with read and write access to one shared vault, for example “Kiji”.",
    pasteToken: "Paste its token here.",
    tokenLabel: "Service account token",
    hideToken: "Hide token",
    showToken: "Show token",
    chooseVault: "This token reaches more than one vault. Choose one.",
    itemCount: (count: number) => (count === 1 ? "1 item" : `${count} items`),
    tokenNote:
      "Kiji keeps the token encrypted and never shows it. New items then go to 1Password, and you can move your Kiji Vault items there.",
    onePasswordVault: "1Password vault",
    connectedOn: "Connected",
    items: "Items",
    itemSplit: (onePassword: number, kijiVault: number) =>
      `${onePassword} in 1Password · ${kijiVault} in Kiji Vault`,
    moving: "Moving…",
    moveToOnePassword: (count: number) =>
      `Move ${count === 1 ? "1 item" : `${count} items`} to 1Password`,
    moveToKijiVault: "Move items to Kiji Vault",
    disconnectOnePassword: "Disconnect 1Password…",
    disconnectOnePasswordQuestion: "Disconnect 1Password?",
    disconnectOnePasswordConsequence:
      "Its items stay in 1Password, and agents can no longer use them. New items go to Kiji Vault again.",
    onePasswordConnected: "1Password connected. New items now go to 1Password.",
    onePasswordConnectedForVault:
      "1Password connected. New Vault items now go to 1Password.",
    onePasswordDisconnected:
      "1Password disconnected. Its items stay in 1Password.",
    itemsMoved: (moved: number, remaining: number) =>
      `${moved === 1 ? "1 item" : `${moved} items`} moved.${
        remaining > 0 ? ` ${remaining} left; move again to continue.` : ""
      }`,
    history: "History",
    historyUnavailable: "The history is not available now.",
    noHistory: "No changes recorded yet.",
    events: {
      item_added: "Added",
      item_added_onepassword: "Added in 1Password",
      item_edited: "Edited",
      sign_in_replaced: "Sign-in replaced",
      item_removed: "Removed",
      item_removed_onepassword: "Archived in 1Password",
      item_moved: "Moved to Kiji Vault",
      item_moved_onepassword: "Moved to 1Password",
      store_connected: "1Password connected",
      store_disconnected: "1Password disconnected",
    },
    // The 1Password card on Integrations.
    agentsNeverSeePassword:
      "Agents use the items through Kiji Pantry and never see a password.",
    vaultKeepsItemsIn: (vaultTitle: string) =>
      `The Vault keeps its items in the 1Password vault ${vaultTitle}.`,
    ownerManagesConnection: "An owner or admin manages this connection.",
    openVault: "Open the Vault",
    /*
     * The API keys tab. A key's kind, its fixed services and the names of the
     * Organisation's model keys are the English values of `keys.ts`; the page
     * finds each one here by that value.
     */
    keys: {
      kinds: {
        api_key: "API key",
        shared_pantry_app: "App authorization",
        webhook_secret: "Webhook secret",
        provider_sign_in: "Provider sign-in",
      },
      services: {
        custom_api: "Custom connector",
        ai_account: "AI account",
      },
      modelKeys: {
        organisation_openai_api_key: "OpenAI API key",
        organisation_anthropic_api_key: "Anthropic API key",
        organisation_google_api_key: "Gemini API key",
      },
      statuses: {
        stored: "Stored",
        revoked: "Revoked",
        missing: "Not stored",
      },
    },
    // What a person reads when a Vault change fails.
    errors: {
      unexpectedResponse: "The server returned an unexpected Vault response.",
      revisionConflict:
        "Someone changed this item. Close it and open it again to see the latest version.",
      limitReached:
        "The Vault is full. Remove an item you no longer use, then try again.",
      invalid: "Check the highlighted details and try again.",
      saveFailed: "Pantry could not save this item. Try again.",
      tokenRefused:
        "1Password refused the service account token. Check the token and its vault access, then try again.",
      vaultUnknown: "The token cannot reach that vault. Choose another vault.",
      rateLimited:
        "1Password limits how often a service account can work. Try again in an hour.",
      storeSilent: "1Password did not answer. Try again in a moment.",
    },
  },
  ja: {
    tabs: {
      all: "すべて",
      website_login: "ログイン",
      contact_profile: "連絡先",
      api_key: "APIキー",
    },
    showItems: "表示する項目",
    searchVault: "Vault を検索",
    searchPlaceholder: "名前、Webサイト、ユーザー名で検索",
    loadingVault: "Vault を読み込んでいます…",
    loadingKeys: "APIキーを読み込んでいます…",
    loading: "読み込んでいます…",
    keysForOwners: "APIキーはオーナーと管理者だけが確認できます",
    keysForOwnersDetail:
      "どのサービスにキーが保存されているかは、オーナーまたは管理者が確認できます。",
    clearSearch: "検索をクリア",
    noMatches: "一致する項目がありません",
    tryAnotherSearch: "別の名前、Webサイト、ユーザー名で検索してください。",
    emptyKeys: "連携でキーを使ってサービスを接続すると、ここに表示されます。",
    emptyContacts: "エージェントがフォームや注文で使える連絡先を保存します。",
    emptyLogins:
      "ログインを一度保存すると、エージェントが代わりにサインインできます。保存したパスワードをエージェントが見ることはありません。",
    emptyReadOnly: "ログインと連絡先は、オーナーまたは管理者が追加できます。",
    emptyTitles: {
      all: "保存したログインや連絡先はありません",
      website_login: "保存したログインはありません",
      contact_profile: "保存した連絡先はありません",
      api_key: "保存したAPIキーはありません",
    },
    vaultItems: "Vault の項目",
    vaultItem: "Vault の項目",
    addLogin: "ログインを追加",
    editLogin: "ログインを編集",
    addContact: "連絡先を追加",
    editContact: "連絡先を編集",
    edit: "編集",
    replaceSignIn: "サインイン情報を置き換え",
    manageIntegrations: "連携を管理",
    manageInIntegrations: "連携で管理",
    loginSaved: "ログインを保存しました。",
    signInReplaced: "サインイン情報を置き換えました。",
    loginUpdated: "ログインを更新しました。",
    contactSaved: "連絡先を保存しました。",
    contactUpdated: "連絡先を更新しました。",
    itemRemovedNamed: (label) => `${label} を削除しました。`,
    itemRemoved: "この項目は削除されました。",
    keyNotListed: "このキーは一覧にありません。",
    keptInOnePassword: "1Password に保存されています。",
    removeLogin: "ログインを削除…",
    removeContact: "連絡先を削除…",
    removeLoginQuestion: "このログインを削除しますか？",
    removeContactQuestion: "この連絡先を削除しますか？",
    removeLoginConsequence:
      "エージェントはこのログインでサインインできなくなります。",
    removeContactConsequence: "エージェントはこの連絡先を使えなくなります。",
    removing: "削除しています…",
    website: "Webサイト",
    websites: "Webサイト",
    numberedWebsite: (number) =>
      number === 1 ? "Webサイト" : `Webサイト ${number}`,
    noHttpsWebsite:
      "https の Webサイトがないため、エージェントは入力できません。編集して追加してください。",
    username: "ユーザー名",
    password: "パスワード",
    savedOn: (date) => `${date}に保存`,
    loginSecretNote: (host) =>
      `エージェントにも人にも表示されません。${
        host === null ? "上の Webサイト" : `${host} `
      }でのみ入力されます。`,
    contact: {
      fullName: "氏名",
      company: "会社名",
      email: "メールアドレス",
      phone: "電話番号",
      address: "住所",
      taxRegistrationNumber: "税番号またはインボイス登録番号",
    },
    service: "サービス",
    type: "種類",
    status: "状態",
    keySecretNote: (service) =>
      `エージェントにも人にも表示されません。Kiji Pantry は ${service} での操作にだけ使います。`,
    discardTitle: "保存していない変更を破棄しますか？",
    discardDetail: "変更内容は失われます。",
    keepEditing: "編集を続ける",
    discardChanges: "変更を破棄",
    originInvalid:
      "https で始まる Webサイトを入力してください（例: shop.example.com）。",
    originMissing: "エージェントがサインインする Webサイトを入力してください。",
    usernameMissing: "ユーザー名またはメールアドレスを入力してください。",
    passwordMissing: "パスワードを入力してください。",
    removeWebsite: (number) => `Webサイト ${number} を削除`,
    addWebsite: "Webサイトを追加",
    name: "名前",
    nameFromWebsite: "空欄にすると、Webサイト名を使います。",
    usernameOrEmail: "ユーザー名またはメールアドレス",
    hidePassword: "パスワードを隠す",
    showPassword: "パスワードを表示",
    formSecretNote: (host, more) =>
      `エージェントには表示されません。${
        host === null
          ? "上の Webサイト"
          : `${host} ${more ? "とほかの Webサイト" : ""}`
      }でのみ入力されます。`,
    labelMissing: "名前を入力してください（例: 店舗、本社）。",
    fullNameMissing: "氏名を入力してください。",
    emailInvalid: "メールアドレスを入力してください（例: name@example.com）。",
    line1Missing: "町名・番地を入力してください。",
    cityMissing: "市区町村を入力してください。",
    countryMissing: "国を選んでください。",
    chooseCountry: "国を選択",
    identity: "基本情報",
    contactDetails: "連絡先",
    nameExample: "例: 店舗、本社",
    streetAddress: "町名・番地",
    addressLine2: "建物名・部屋番号",
    city: "市区町村",
    region: "都道府県・州",
    postalCode: "郵便番号",
    country: "国",
    taxExample: "例: T1234567890123",
    storedInKijiVault: "Kiji Vault に保存",
    storedInOnePassword: "1Password に保存 · ",
    onePasswordSilent:
      "1Password から応答がないため、Kiji Vault の項目だけを表示しています。",
    manageStorage: "保存先を管理",
    connectOnePassword: "1Password を接続",
    onePasswordNotConnected: "1Password は接続されていません。",
    createServiceAccount:
      "1Password で、共有の保管庫1つに読み書きできるサービスアカウントを作成します（例: 「Kiji」）。",
    pasteToken: "そのトークンをここに貼り付けます。",
    tokenLabel: "サービスアカウントのトークン",
    hideToken: "トークンを隠す",
    showToken: "トークンを表示",
    chooseVault:
      "このトークンは複数の保管庫にアクセスできます。1つ選んでください。",
    itemCount: (count) => `${count}件`,
    tokenNote:
      "Kiji はトークンを暗号化して保存し、表示しません。接続後は新しい項目が 1Password に保存され、Kiji Vault の項目も移動できます。",
    onePasswordVault: "1Password の保管庫",
    connectedOn: "接続日",
    items: "項目",
    itemSplit: (onePassword, kijiVault) =>
      `1Password に${onePassword}件 · Kiji Vault に${kijiVault}件`,
    moving: "移動しています…",
    moveToOnePassword: (count) => `${count}件を 1Password に移動`,
    moveToKijiVault: "項目を Kiji Vault に移動",
    disconnectOnePassword: "1Password の接続を解除…",
    disconnectOnePasswordQuestion: "1Password の接続を解除しますか？",
    disconnectOnePasswordConsequence:
      "項目は 1Password に残りますが、エージェントは使えなくなります。新しい項目は再び Kiji Vault に保存されます。",
    onePasswordConnected:
      "1Password を接続しました。新しい項目は 1Password に保存されます。",
    onePasswordConnectedForVault:
      "1Password を接続しました。Vault の新しい項目は 1Password に保存されます。",
    onePasswordDisconnected:
      "1Password の接続を解除しました。項目は 1Password に残ります。",
    itemsMoved: (moved, remaining) =>
      `${moved}件を移動しました。${
        remaining > 0
          ? `残りは${remaining}件です。続けるには、もう一度移動してください。`
          : ""
      }`,
    history: "履歴",
    historyUnavailable: "現在、履歴を表示できません。",
    noHistory: "変更の記録はまだありません。",
    events: {
      item_added: "追加",
      item_added_onepassword: "1Password で追加",
      item_edited: "編集",
      sign_in_replaced: "サインイン情報を置き換え",
      item_removed: "削除",
      item_removed_onepassword: "1Password でアーカイブ",
      item_moved: "Kiji Vault に移動",
      item_moved_onepassword: "1Password に移動",
      store_connected: "1Password を接続",
      store_disconnected: "1Password の接続を解除",
    },
    agentsNeverSeePassword:
      "エージェントは Kiji Pantry を通して項目を使い、パスワードを見ることはありません。",
    vaultKeepsItemsIn: (vaultTitle) =>
      `Vault の項目は 1Password の保管庫「${vaultTitle}」に保存されています。`,
    ownerManagesConnection: "この接続はオーナーまたは管理者が管理します。",
    openVault: "Vault を開く",
    keys: {
      kinds: {
        api_key: "APIキー",
        shared_pantry_app: "アプリの承認",
        webhook_secret: "Webhook シークレット",
        provider_sign_in: "サービスへのサインイン",
      },
      services: {
        custom_api: "カスタムコネクタ",
        ai_account: "AI アカウント",
      },
      modelKeys: {
        organisation_openai_api_key: "OpenAI APIキー",
        organisation_anthropic_api_key: "Anthropic APIキー",
        organisation_google_api_key: "Gemini APIキー",
      },
      statuses: {
        stored: "保存済み",
        revoked: "取り消し済み",
        missing: "未保存",
      },
    },
    errors: {
      unexpectedResponse: "サーバーから想定外の Vault の応答がありました。",
      revisionConflict:
        "ほかの人がこの項目を変更しました。最新の内容を見るには、閉じてからもう一度開いてください。",
      limitReached:
        "Vault がいっぱいです。使っていない項目を削除してから、もう一度お試しください。",
      invalid: "強調表示された内容を確認して、もう一度お試しください。",
      saveFailed:
        "Pantry はこの項目を保存できませんでした。もう一度お試しください。",
      tokenRefused:
        "1Password がサービスアカウントのトークンを拒否しました。トークンと保管庫へのアクセス権を確認して、もう一度お試しください。",
      vaultUnknown:
        "このトークンではその保管庫にアクセスできません。別の保管庫を選んでください。",
      rateLimited:
        "1Password はサービスアカウントの操作回数を制限しています。1時間後にもう一度お試しください。",
      storeSilent:
        "1Password から応答がありません。しばらくしてから、もう一度お試しください。",
    },
  },
});

export type VaultMessages = (typeof VAULT_MESSAGES)["en"];

/** The Vault text in the Portal's language, for code outside a component. */
export function vaultMessages(): VaultMessages {
  return VAULT_MESSAGES[portalLanguage()];
}

/** A day of the Vault's history and items: "Oct 10, 2026" or "2026年10月10日". */
export function formatVaultDate(at: number): string {
  return new Date(at).toLocaleDateString(portalLocale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
