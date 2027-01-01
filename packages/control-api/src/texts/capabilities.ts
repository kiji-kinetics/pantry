import { defineServerTexts } from "@kiji-kinetics/std/language";

export const CAPABILITY_TEXTS = defineServerTexts({
  "Read Case context": "ケースのコンテキストを読む",
  "View accepted Case context available to the current authority.":
    "現在の権限で使える、受け入れ済みのケースのコンテキストを表示します。",
  "Read context collection metadata": "関連するケースのメタデータを読む",
  "View authorized related-Case references and relationship metadata without source content.":
    "許可された関連するケースの参照と、その関係のメタデータを表示します。元の内容は含みません。",
  "Discover connected integrations": "接続した連携を確認する",
  "View bounded connection metadata and the data classes readable by the current authority.":
    "接続についての限られたメタデータと、現在の権限で読めるデータの種類を表示します。",
  "Read connected files": "接続したファイルを読む",
  "Read approved files from an exact connected account and file or folder scope.":
    "接続した特定のアカウントの、指定したファイルまたはフォルダーの範囲から、承認済みのファイルを読みます。",
  "Inspect a message attachment": "メッセージの添付ファイルを確認する",
  "Read bounded text or technical metadata from a file attached to the current message, after re-verifying its digest.":
    "現在のメッセージに添付されたファイルのダイジェストを再確認してから、そのファイルの限られたテキストまたは技術的なメタデータを読みます。",
  "Read a public link from a message": "メッセージ内の公開リンクを読む",
  "Fetch a bounded, credential-free read of one public HTTP(S) link carried by the current message. Private and metadata destinations are refused.":
    "現在のメッセージにある公開の HTTP(S) リンク1件を、認証情報なしで、限られた範囲で読み込みます。非公開の送り先とメタデータの送り先は拒否します。",
  "Read a connected mailbox": "接続したメールボックスを読む",
  "Search and read a bounded page of messages from an exact connected Gmail mailbox.":
    "接続した特定の Gmail メールボックスでメッセージを検索し、限られた件数を読みます。",
  "Propose an email reply": "メールの返信を提案する",
  "Create a visible Gmail reply draft for an exact message and queue it for human approval.":
    "特定のメッセージへの Gmail の返信の下書きを見える形で作成し、人の承認待ちにします。",
  "Propose an operational email": "業務メールを提案する",
  "Prepare one plain-text email to an exact Customer or Supplier contact for human approval.":
    "特定のお客様または仕入れ先の連絡先に送るプレーンテキストのメールを1通準備し、人の承認を待ちます。",
  "Draft a Slack message": "Slack のメッセージを下書きする",
  "Prepare one plain-text message for a connected Slack channel. A person sends it from the chat card.":
    "接続した Slack チャンネルに送るプレーンテキストのメッセージを1件準備します。送信は人がチャットのカードから行います。",
  "Read active WhatsApp support Cases":
    "対応中の WhatsApp サポートのケースを読む",
  "Read bounded active WhatsApp support messages from an exact connected phone-number account.":
    "接続した特定の電話番号のアカウントから、対応中の WhatsApp サポートのメッセージを限られた範囲で読みます。",
  "Send WhatsApp support replies": "WhatsApp サポートの返信を送る",
  "Send an exact requester-authorized reply to an active WhatsApp support Case.":
    "依頼者が許可した返信を、そのまま、対応中の WhatsApp サポートのケースに送ります。",
  "Read the commerce data of the shop": "販売データを読む",
  "Read the scoped commerce graph assembled for an agent.":
    "エージェントのためにまとめた、範囲内の販売データのグラフを読みます。",
  "Read commerce records": "販売の記録を読む",
  "Read commerce records within an exact commerce-read scope.":
    "指定した販売の読み取り範囲の中で、販売の記録を読みます。",
  "Edit a product description draft": "商品説明の下書きを編集する",
  "Replace exact passages in the shared description draft of a product, and take such a change back. This changes no product.":
    "商品の共有の説明下書きで、指定した文章を置き換え、その変更を元に戻します。商品自体は変更しません。",
  "Read the shared menu draft": "共有のメニューの下書きを読む",
  "Read the current shared menu, its item positions and document revision, and the drafts of its screen boards.":
    "現在の共有メニュー、その項目の位置と文書のバージョン、画面の下書きを読みます。",
  "Edit the shared menu draft": "共有のメニューの下書きを編集する",
  "Change the shared menu's title, sections and items, and the drafts of its screen boards. It can also ask to publish a board or the menu: the person who asked confirms a board, and an owner or an admin decides the menu. A price change is a separate right.":
    "共有メニューのタイトル、セクション、項目と、画面の下書きを変更します。画面やメニューの公開も依頼できます。画面の公開は依頼した人が確認し、メニューの公開はオーナーまたは管理者が決定します。価格の変更は別の権限です。",
  "Change the card terminal of a counter": "カウンターの決済端末を変更する",
  "Let a test device of the Square sandbox or the Square app on a tablet take the cards of a counter, and stop the terminal of a counter, as staff do on Counters & payments. An admin or owner confirms each change. Operators can request a stop. This takes no payment and pairs no Square Terminal. A person enters the pairing code.":
    "人が「カウンターと決済」で行うように、カウンターのカード決済をSquareサンドボックスのテスト端末またはタブレットのSquareアプリにし、カウンターの決済端末を停止します。各変更は管理者またはオーナーが承認します。オペレーターは停止を申請できます。決済は行わず、Square Terminalのペアリングも行いません。ペアリングコードは人が入力します。",
  "Propose a change of the members": "メンバーの変更を提案する",
  "Propose the role of a member, the removal of a member, an invitation to the shop, or the end of an invitation, as an admin does on the Organisation settings. A person confirms each step: a change of a role or of the members needs a passkey or a new Google sign-in. Only for an admin or the owner who asked.":
    "管理者が組織の設定で行うように、メンバーの役割の変更、メンバーの削除、店舗への招待、招待の取り消しを提案します。各操作は人が確認します。役割やメンバーの変更には、パスキーまたはGoogleでの再ログインが必要です。依頼した管理者またはオーナーだけが使えます。",
  "Propose a change of the organisation": "組織の変更を提案する",
  "Propose the name of the organisation, its archive, its deletion, or the removal of a logo, as on the Organisations page. A person confirms each step: an archive or a deletion needs a passkey or a new Google sign-in. Only for an admin or the owner who asked.":
    "「組織」のページと同じように、組織の名前、アーカイブ、削除、ロゴの削除を提案します。各操作は人が確認します。アーカイブと削除には、パスキーまたはGoogleでの再ログインが必要です。依頼した管理者またはオーナーだけが使えます。",
  "Propose a change of the access": "アクセスの変更を提案する",
  "Propose who may do what in the shop, the access defaults, or the AI limits of a run, as an admin does on the Access page. A person confirms each change: a change of the access needs a passkey or a new Google sign-in. Only for an admin or the owner who asked.":
    "管理者が「アクセス」ページで行うように、店舗での権限、アクセスの初期設定、または1回の実行のAIの上限の変更を提案します。各変更は人が確認します。アクセスの変更には、パスキーまたはGoogleでの再ログインが必要です。依頼した管理者またはオーナーだけが使えます。",
  "Propose a change of the agents": "エージェントの変更を提案する",
  "Propose an area of work, a skill, an agent or its schedule, the event that starts an agent, its token limit, or a run of an agent, as an admin does on the Agents page. A person confirms each step: a new permission of an agent needs a passkey or a new Google sign-in. Only for an admin or the owner who asked.":
    "管理者がエージェントのページで行うように、エリア、スキル、エージェントとその予定、開始のきっかけ、トークン上限、エージェントの実行を提案します。各操作は人が確認します。エージェントに新しい権限を与えるには、パスキーまたはGoogleでの再ログインが必要です。依頼した管理者またはオーナーだけが使えます。",
  "Keep the chats in order": "チャットを整理する",
  "Rename, pin, archive, move, branch or delete a Portal chat of the person who asked, and set, pause, resume, clear or complete its goal. A person confirms a goal, a branch and a delete on a card. The agent reaches only a chat that this person can open.":
    "依頼した人のポータルのチャットについて、名前の変更、固定、アーカイブ、移動、分岐、削除と、目標の設定、一時停止、再開、削除、完了を行います。目標、分岐、削除は人がカードで確認します。エージェントが扱えるのは、依頼した人が開けるチャットだけです。",
  "Share a chat or a project": "チャットやプロジェクトを共有する",
  "Share a Portal chat with the members of a shared project, share a project with other members of the shop, or change the members of a project. The person who asked confirms each step on a card that names who can read it.":
    "ポータルのチャットを共有プロジェクトのメンバーに共有する、プロジェクトを店舗の他のメンバーに共有する、またはプロジェクトのメンバーを変更します。依頼した人が、誰が読めるかを示すカードで各操作を確認します。",
  "Create and change projects": "プロジェクトを作成・変更する",
  "Create, edit or delete a project of the person who asked, choose the default project, or move a Case to another project. A person confirms each change of a project on a card. The agent reaches only a project that this person can open.":
    "依頼した人のプロジェクトの作成、編集、削除、既定のプロジェクトの選択、別のプロジェクトへのケースの移動を行います。プロジェクトの変更は人がカードで確認します。エージェントが扱えるのは、依頼した人が開けるプロジェクトだけです。",
  "Change the display of the person who asked":
    "依頼した人の表示設定を変更する",
  "Change the language, the light or dark mode or the theme of Pantry for the person who asked. It changes nothing for other people, and each change has an Undo.":
    "依頼した人のPantryの言語、ライトモードとダークモード、テーマを変更します。他の人の表示は変わらず、各変更は元に戻せます。",
  "Change the Google profile connection": "Googleプロフィールの接続を変更する",
  "Choose which location of the connected Google Business Profile the shop compares with, and end the connection, as an admin does in the Google Maps section of the Menu Designer page. A person confirms each change on a card. It changes nothing on Google, and it starts no connection: a person signs in with Google on the page. Only for a person who may do this on the page.":
    "管理者が「メニューデザイナー」のGoogleマップの欄で行うように、接続済みのGoogleビジネスプロフィールのうち店舗と比較する場所を選び、接続を終了します。各変更は人がカードで確認します。Google上の内容は変更せず、接続の開始も行いません。Googleへのサインインは人がページで行います。ページで同じ操作ができる人だけが対象です。",
  "Change a connected account": "接続したアカウントを変更する",
  "Turn off or remove a connected account such as Square, Slack, Gmail, Google Drive or WhatsApp, choose the main account of a service, and read the contents of a Slack or Square account again, as an admin does on the Integrations page. A person confirms each change on a card. It connects no account and reads no key: a person signs in on the page. Only for a person who may do this on the page.":
    "管理者が「連携」ページで行うように、Square、Slack、Gmail、Google Drive、WhatsAppなどの接続済みアカウントをオフにする、または削除する、サービスのメインのアカウントを選ぶ、SlackやSquareの内容を読み直す、という操作をします。各変更は人がカードで確認します。アカウントの接続は行わず、キーも読みません。サインインは人がページで行います。ページで同じ操作ができる人だけが対象です。",
  "Change how Slack reaches the shop": "Slackとのつながりを変更する",
  "Add a Slack channel to the shop, choose how long the model thinks for an answer in Slack, and choose which organisation answers the direct messages of the person who asks, as on the Integrations page. A person confirms each change on a card. It posts nothing in Slack. Only for a person who may do this on the page.":
    "「連携」ページと同じように、Slackのチャンネルを店舗に追加する、Slackの回答でモデルが考える深さを選ぶ、依頼した人のダイレクトメッセージに答える組織を選ぶ、という操作をします。各変更は人がカードで確認します。Slackには何も投稿しません。ページで同じ操作ができる人だけが対象です。",
  "Choose the AI model that answers": "回答するAIモデルを選ぶ",
  "Choose which connected AI account answers for the shop: ChatGPT, Claude or Kiji AI, as an admin does on the Integrations page. A person confirms each change on a card. It connects no account and takes no key: a person does that on the page. Only for a person who may do this on the page.":
    "管理者が「連携」ページで行うように、店舗の質問に答えるAIアカウント（ChatGPT、Claude、Kiji AI）を選びます。各変更は人がカードで確認します。アカウントの接続は行わず、キーも受け取りません。それは人がページで行います。ページで同じ操作ができる人だけが対象です。",
  "Take sales at the counter": "カウンターで会計する",
  "Ring up a sale at the counter, record its cash, check or cancel its card payment and print its receipt, as staff do on the Register. A person confirms each step on a card: no sale opens, no drawer opens and no paper prints before that. Only for a person who may do this on the page.":
    "スタッフが「レジ」で行うように、店頭の会計を始め、現金を記録し、カード決済を確認または取り消し、レシートを印刷します。操作ごとに人がカードで確認します。それまで会計は始まらず、ドロワーは開かず、レシートも印刷されません。このページでこの操作ができる人だけが使えます。",
  "Refund counter sales in cash": "店頭の会計を現金で返金する",
  "Record that the shop gives the whole amount of a paid counter sale back in cash from the drawer. An owner or admin confirms each refund on a card. It sends no money to a card. Only for a person who may do this on the page.":
    "支払い済みの店頭の会計の全額を、ドロワーの現金で返したことを記録します。返金ごとにオーナーまたは管理者がカードで確認します。カードへの返金は行いません。このページでこの操作ができる人だけが使えます。",
  "Move orders through the shop's order queue":
    "ショップの注文キューで注文を進める",
  "Start an order, mark it ready and hand it over, as staff do on the order queue page. Start and Ready normally run immediately. Hand-over needs confirmation. Only for a person who may do this on the page.":
    "スタッフが「注文キュー」のページで行うように、注文を開始し、準備完了にして、お渡しします。通常、開始と準備完了はすぐに反映されます。お渡しには確認が必要です。このページでこの操作ができる人だけが使えます。",
  "Mark menu items sold out today": "メニュー項目を本日売り切れにする",
  "Mark a menu item sold out until the shop's next midnight, or clear the mark, as staff do on the order queue page, and record a customer who asked for a sold-out item. Only for a person who may do this on the page.":
    "スタッフが「注文キュー」のページで行うように、メニュー項目をショップの次の深夜0時まで売り切れにするか、その表示を解除します。売り切れの商品を尋ねたお客様も記録します。このページでこの操作ができる人だけが使えます。",
  "Change the order-ahead settings": "事前注文の設定を変更する",
  "Turn order ahead on or off, change its days, slots and cut-off, or pause it until the shop's next midnight, as a person does on the Menu items sheet. The person who asked confirms a change of the settings on a card. Only for a person who may do this on the page.":
    "「メニュー項目」のシートで行うように、事前注文のオンとオフを切り替え、曜日、時間枠、締め切りを変更し、またはショップの次の深夜0時まで一時停止します。設定の変更は、依頼した人がカードで確認します。このページでこの操作ができる人だけが使えます。",
  "Make and turn off discounts": "割引を作成・停止する",
  "Make a discount code or an automatic discount, or turn one off, as an admin does on the Discounts page. Only for a person who may do this on the page.":
    "管理者が「割引」のページで行うように、割引コードまたは自動の割引を作成し、または停止します。このページでこの操作ができる人だけが使えます。",
  "Change the price of a product": "商品の価格を変更する",
  "Change the price that buyers pay for one product or one menu item, or set a deal on a menu item. An owner or an admin decides each price on a card, and staff can ask for the price of a menu item. It changes no cost, no discount and no order that exists.":
    "1つの商品またはメニューの1品の販売価格を変更し、メニューの商品にセール価格を設定します。価格ごとに、オーナーまたは管理者がカードで決定します。スタッフはメニューの商品の価格を依頼できます。原価、割引、既存の注文は変わりません。",
  "Change the products of the shop": "ショップの商品を変更する",
  "Change the name or the description of a product, archive or restore it, delete it, or put its photos in another order, as an owner or admin does on the Products page. The person who asked confirms a new text on a card, and an owner or admin confirms an archive, a restore and a delete. Only for a person who may do this on the page.":
    "オーナーまたは管理者が「商品」のページで行うように、商品の名前や説明を変更し、アーカイブまたは復元し、削除し、写真の順番を変更します。新しい文章は依頼した人がカードで確認し、アーカイブ、復元、削除はオーナーまたは管理者が確認します。このページでこの操作ができる人だけが使えます。",
  "Prepare checkout profiles of the shop":
    "ショップのチェックアウトプロファイルを準備する",
  "Make a draft of a checkout profile, change the draft, or retire a published profile that no storefront uses, as an owner or admin does on the Checkout page. A draft has no effect on a buyer, and it never publishes or activates a profile: a person does that on the Checkout page. An owner or admin confirms a retirement on a card. It reads and changes no key of a payment account. Only for a person who may do this on the page.":
    "オーナーまたは管理者が「チェックアウト」のページで行うように、チェックアウトプロファイルの下書きを作成・変更し、またはどのストアも使っていない公開済みのプロファイルを終了します。下書きは購入者に影響しません。プロファイルの公開と有効化は行いません。それは人が「チェックアウト」のページで行います。終了は、オーナーまたは管理者がカードで確認します。決済アカウントのキーは読み取らず、変更もしません。このページで同じ操作ができる人に限ります。",
  "Change the days that the shop ships": "発送日の設定を変更する",
  "Turn delivery dates on or off, or change the preparation days, the cut-off, the ship days and the limits, as an admin does on the Orders page. The person who asked confirms each change on a card. Only for a person who may do this on the page.":
    "管理者が「注文」のページで行うように、お届け日指定のオンとオフを切り替え、準備日数、締め切り、発送する曜日、上限を変更します。変更は、依頼した人がカードで確認します。このページでこの操作ができる人だけが使えます。",
  "Change the location of the shop": "店舗の場所を変更する",
  "Set or remove the address and the map position that buyers see on the order page of a pickup order, as an admin does on the Hours & roster page. The person who asked confirms each change on a card. Only for a person who may do this on the page.":
    "管理者が「営業時間とシフト」のページで行うように、店頭受け取りの注文ページでお客様に表示する住所と地図の位置を設定し、または削除します。変更は、依頼した人がカードで確認します。このページでこの操作ができる人だけが使えます。",
  "Create and edit recipes": "レシピを作成・編集する",
  "Add a recipe, or save a new revision of one, as staff do on the Recipes page. Earlier production keeps its revision. Only for a person who may do this on the page.":
    "スタッフが「レシピ」のページで行うように、レシピを追加するか、新しいバージョンを保存します。以前の製造は、そのときのバージョンのままです。このページでこの操作ができる人だけが使えます。",
  "Save supplier pack prices and cost plan":
    "仕入れ先のパック価格と原価の計画を保存する",
  "Save a stock item's supplier pack price, unit or 7-day bulk tier, or save fixed daily labor, rent and Mon-Sun product unit plans, as staff do on the Costs & margins page. Pull edits from the linked Google Sheet into the draft. Choose a market price for a stock item. It moves no stock, changes no menu prices and pays nothing. Only for a person who may do this on the page.":
    "スタッフが「原価と利益率」のページで行うように、在庫品目の仕入れ先のパック価格、単位、7日間のまとめ買い価格を保存するか、1日の固定の人件費、家賃、月曜から日曜の商品の数量の計画を保存します。リンク済みの Google スプレッドシートでの編集を下書きに取り込みます。在庫品目の市場価格も選びます。在庫は動かさず、メニューの価格は変えず、支払いもしません。このページでこの操作ができる人だけが使えます。",
  "Add suppliers": "仕入れ先を追加する",
  "Add a supplier to the supplier directory, or set a supplier's invoice registration number (T-number), as staff do on the Suppliers page. It gives no bank details and pays nothing. Only for a person who may do this on the page.":
    "スタッフが「仕入れ先」のページで行うように、仕入れ先の一覧に仕入れ先を追加するか、仕入れ先の適格請求書発行事業者登録番号（T番号）を設定します。口座情報は渡さず、支払いもしません。このページでこの操作ができる人だけが使えます。",
  "Receive, count and adjust stock": "在庫の入荷、数、調整を記録する",
  "Record a delivery, a count, or waste, damage and a correction of stock, as staff do on the Stock page. The person who asked confirms each change on a card. It moves no money. Only for a person who may do this on the page.":
    "スタッフが「在庫」のページで行うように、入荷、数えた数量、廃棄・破損・修正による在庫の変更を記録します。依頼した人が、変更ごとにカードで確認します。お金は動きません。このページでこの操作ができる人だけが使えます。",
  "Accept, schedule and complete production requests":
    "製造依頼の受付・予定の登録・完了を記録する",
  "Accept or schedule individual production requests immediately. In chat, review and confirm a whole plan or confirm completion. This does not change stock or give purchasing access.":
    "個別の製造依頼の受付と予定の登録はすぐに反映されます。チャットでは計画全体の受付と完了の記録を本人が確認します。在庫は変わらず、仕入れの権限も付与されません。",
  "Export costs to Google Sheets": "原価を Google スプレッドシートに送る",
  "Replace the linked spreadsheet tabs with saved costs. Only admins and owners can choose the spreadsheet or change automatic exports. Operators need this grant on the page and in chat.":
    "保存済みの原価でリンク先のシートを上書きします。リンク先と自動送信を変更できるのは管理者とオーナーのみです。オペレーターはページでもチャットでもこの権限が必要です。",
  "Resume a paused device": "一時停止中のデバイスを再開する",
  "Clear a pause after a person confirms the device. Restrictions and unresolved task results still block new work.":
    "対象を人が確認してから一時停止を解除します。制限や結果未確認の作業がある場合、新しい作業は開始できません。",
  "Manage purchasing": "仕入れを管理する",
  "Record and update supplier orders, refresh the purchase list and maintain suppliers. An admin or owner with this grant can set up purchasing. This grant applies on the page and in chat. It does not send orders or authorize payments.":
    "仕入れ先への発注の記録と更新、発注リストの更新、仕入れ先の管理ができます。この権限を持つ管理者またはオーナーは、仕入れを設定できます。ページとチャットの両方に適用されます。注文の送信や支払いの承認はできません。",
  "Request production": "製造を依頼する",
  "Ask the kitchen to make a product or set up production requests. This does not give purchasing access.":
    "商品の製造をキッチンに依頼し、製造依頼を設定できます。仕入れの権限は付与されません。",
  "Read shop devices": "ショップのデバイスを読む",
  "Read the shop's gateways and kitchen devices: if each one can take the next task, its connection, its health and its current work.":
    "ショップのゲートウェイとキッチンのデバイスを読みます。それぞれが次のタスクを受けられるか、接続、状態、現在の作業がわかります。",
  "Read recipe workflows": "レシピのワークフローを読む",
  "Read a recipe's applied workflow in Kitchen: its steps, arrows, revision, the findings of its last run and the proposals that wait for a person.":
    "Kitchen でレシピに適用したワークフローを読みます。手順、矢印、バージョン、前回の実行でわかったこと、人の判断を待つ提案が対象です。",
  "Run a Kitchen schedule": "Kitchen のスケジュールを実行する",
  "Run a Kitchen recipe or workflow schedule on the server using stored physics operation summaries, without an open browser page. Native tasks with no stored summary use declared durations and are marked not verified.":
    "保存済みの物理シミュレーションの作業の要約を使って、Kitchen のレシピまたはワークフローのスケジュールをサーバーで実行します。ブラウザーのページを開く必要はありません。保存済みの要約がないネイティブのタスクは、宣言された時間を使い、未検証として表示します。",
  "Read Kitchen scenarios and layouts": "Kitchen のシナリオとレイアウトを読む",
  "Read Kitchen product-workflow bindings, custom floor layouts and saved customer scenarios for this Organisation.":
    "この組織の、Kitchen の商品とワークフローの紐付け、カスタムのフロアのレイアウト、保存済みの顧客シナリオを読みます。",
  "Set Kitchen product-workflow bindings":
    "Kitchen の商品とワークフローの紐付けを設定する",
  "Bind or unbind a shop inventory item at a location to an applied Kitchen recipe workflow. Restricted to owners and administrators.":
    "ある場所のショップの在庫品目を、Kitchen で適用したレシピのワークフローに紐付けるか、紐付けを解除します。オーナーと管理者だけが使えます。",
  "Run analytics-informed Kitchen scenarios":
    "分析に基づく Kitchen のシナリオを実行する",
  "Compile and run Tier-1 Kitchen scenarios and multi-variant sweeps from Kiji Pantry sales, stock, waste and Plan 106 sell-out analytics without mutating live stock or orders.":
    "Kiji Pantry の売上、在庫、廃棄と Plan 106 の売り切れの分析から、Tier-1 の Kitchen のシナリオと複数の条件の比較を作成して実行します。実際の在庫と注文は変更しません。",
  "Save Kitchen scenarios and floor layouts":
    "Kitchen のシナリオとフロアのレイアウトを保存する",
  "Save, delete and restore the floor layouts and the scenarios of the kitchen simulator. Each member reads them, and the person who asked confirms a save or a delete on a card. The real shop does not change.":
    "キッチンのシミュレーターの間取りとシナリオを保存、削除、復元します。すべてのメンバーが読めます。保存と削除は、依頼した人がカードで確認します。実際の店舗は変わりません。",
  "Propose a recipe workflow change": "レシピのワークフローの変更を提案する",
  "Store a proposed change to a recipe's workflow for an owner or administrator to approve. It changes nothing that a person or a run uses until they approve it.":
    "レシピのワークフローへの変更の提案を保存し、オーナーまたは管理者の承認を待ちます。承認されるまで、人や実行が使うものは何も変わりません。",
  "Pause work on a shop device": "ショップのデバイスの作業を一時停止する",
  "Stop new work on one kitchen device and ask its gateway to pause, as staff do on the Devices page. It is not an emergency stop. Only for a person who may do this on the page.":
    "スタッフが「デバイス」のページで行うように、キッチンのデバイス1台で新しい作業を止め、そのゲートウェイに一時停止を依頼します。非常停止ではありません。このページでこの操作ができる人だけが使えます。",
  "Change shop devices": "ショップのデバイスを変更する",
  "Restrict, rename, move, confirm or remove a gateway or a kitchen device, set the limits of a sensor, and change the alert times and the camera switch, as staff do on the Devices page. A person confirms each change on a card. It sends no motion command. Only for a person who may do this on the page.":
    "スタッフが「デバイス」のページで行うように、ゲートウェイまたはキッチンのデバイスの制限、名前の変更、移動、確認、削除を行い、センサーのしきい値を設定し、アラート時間とカメラの切り替えを変更します。変更ごとに人がカードで確認します。動作の指令は送りません。このページでこの操作ができる人だけが使えます。",
  "Ask a camera for a snapshot": "カメラにスナップショットを依頼する",
  "Ask one shop camera for one still image, as a person does on the Devices page. The person who asked confirms it on a card, and sees the image on the Devices page. The image never reaches a model. Only for a person who may see camera snapshots.":
    "人が「デバイス」のページで行うように、ショップのカメラ1台に静止画1枚を依頼します。依頼した人がカードで確認し、画像は「デバイス」のページで見ます。画像がモデルに渡ることはありません。カメラのスナップショットを見られる人だけが使えます。",
  "See camera snapshots": "カメラのスナップショットを見る",
  "See when a shop camera took a still image. A person with this access sees the image on the Devices page. An agent reads only the time and the reason, and the image never reaches a model.":
    "ショップのカメラが静止画を撮った時刻を見ます。このアクセスを持つ人は「デバイス」のページで画像を見られます。エージェントが読むのは時刻と理由だけで、画像はモデルに届きません。",
  "Read the Jev settings": "Jev の設定を読む",
  "Read who pays for Jev, if its key works, each Jev switch and the mailboxes that Jev sorts, as on the Settings › Jev page.":
    "「設定 › Jev」のページと同じように、Jev の支払いをする人、キーが使えるか、Jev の各スイッチ、Jev が仕分けるメールボックスを読みます。",
  "Change the Jev settings": "Jev の設定を変更する",
  "Turn a Jev switch on or off, and turn the paid use of Jev on or off with its monthly limit, as on the Settings › Jev page. An admin decides a switch and the owner decides the paid use. A person confirms each change on a card, because a switch that is on sends new data to TypeSafe and paid use costs money. Only for a person who may do this on the page.":
    "「設定 › Jev」のページと同じように、Jev の各スイッチと、月の上限額を付けた有料利用のオンとオフを切り替えます。スイッチは管理者が、有料利用はオーナーが決めます。オンのスイッチは新しいデータを TypeSafe に送り、有料利用には料金がかかるため、各変更は人がカードで確認します。ページで同じ操作ができる人だけが対象です。",
  "Read the billing state": "請求の状態を読む",
  "Read the plan, the payment state, the free and paid Jev use of the month and the spending limit, as on the Settings › Billing page. Only for the owner or an admin. It shows no card.":
    "「設定 › 請求」のページと同じように、プラン、支払いの状態、今月の Jev の無料と有料の利用、上限額を読みます。オーナーまたは管理者だけが使えます。カードの情報は表示しません。",
  "Buy credits for Kiji AI": "Kiji AI のクレジットを購入する",
  "Buy credits for Kiji AI on the Settings › Billing page. The owner can always do this. Give it to an admin who must buy credits too. The plan and the card stay with the owner. An agent has no tool for it.":
    "「設定 › 請求」のページで Kiji AI のクレジットを購入します。オーナーはいつでも購入できます。購入が必要な管理者にもこの権限を付与できます。プランとカードの管理はオーナーだけが行います。エージェントにはこのためのツールはありません。",
  "Propose a change of the shop hours": "ショップの営業時間の変更を提案する",
  "Propose new hours for one date, such as a holiday, or for one weekday. The person who asked confirms the exact hours on a card. The QR order page and the device alerts then use them.":
    "祝日などの1日、または1つの曜日の新しい営業時間を提案します。依頼した人が、カードで正確な時間を確定します。その後、QR の注文ページとデバイスの通知がその時間を使います。",
  "Read the books": "帳簿を読む",
  "Read the books of the shop, as on the Books page: the trial balance of a month, the ledger of an account and the entries of a month or of a source. Only for an admin or the owner; an operator reads only the bank or card lines that Sous Chef asked them about.":
    "「帳簿」のページと同じように、ショップの帳簿を読みます。月の残高試算表、勘定科目の元帳、月または取引元の仕訳が対象です。管理者とオーナーだけが使えます。オペレーターは、Sous Chef が領収書をお願いした銀行またはカードの明細だけを読めます。",
  "Propose an entry of the books": "帳簿の仕訳の記帳を提案する",
  "Propose an entry of the books, as on the Books page: a manual entry, an expense with no receipt, a supplier's bill with no file, the fee of a provider's payout or the stock of a month end. An admin or the owner who asked confirms it on a card; then the entry posts. A posted entry never changes: a reversal corrects it.":
    "「帳簿」のページと同じように、仕訳の記帳を提案します。振替伝票、領収書のない経費、ファイルのない仕入先の請求書、決済サービスの入金の手数料、月末の棚卸です。依頼した管理者またはオーナーがカードで確定すると、仕訳を記帳します。記帳した仕訳は変更されません。取消の仕訳で訂正します。",
  "Propose the reversal of an entry of the books": "帳簿の仕訳の取消を提案する",
  "Put an expense in the books for a check": "経費を確認待ちで帳簿に入れる",
  "Put an expense of the shop in the books from the words of the person who asked, as a row that waits on the Books page. It posts nothing: an admin or the owner checks the row and confirms it. For an operator, an admin or the owner.":
    "依頼した人の言葉から、ショップの経費を「帳簿」のページで確認を待つ行として帳簿に入れます。仕訳は確定しません。管理者またはオーナーが行を確かめて確定します。オペレーター、管理者、オーナーが使えます。",
  "Propose the reversal of one entry of the books, as on the Books page. An admin or the owner confirms it on a card. The books get a new entry with each line on the other side; the first entry stays.":
    "「帳簿」のページと同じように、帳簿の1つの仕訳の取消を提案します。管理者またはオーナーがカードで確定します。帳簿には各行の貸借を逆にした新しい仕訳が入り、元の仕訳は残ります。",
  "Propose a change of a setting of the books": "帳簿の設定の変更を提案する",
  "Propose a change of a setting of the books, as on the Books page, such as the amount under which a receipt posts by itself. An admin or the owner confirms it on a card.":
    "「帳簿」のページと同じように、帳簿の設定の変更を提案します。たとえば、領収書が自動で記帳される金額の上限です。管理者またはオーナーがカードで確定します。",
  "Propose the post of the payouts of a month": "1か月分の入金の記帳を提案する",
  "Propose the post of the payouts that a payment provider sent to the bank in a month, as on the Books page. An admin or the owner confirms it on a card. Each payout becomes one entry: the bank, the fees and the sales that it pays out.":
    "「帳簿」のページと同じように、決済サービスがその月に銀行へ送った入金の記帳を提案します。管理者またはオーナーがカードで確定します。1回の入金が1つの仕訳になります。銀行、手数料、そして入金の対象の売上です。",
  "Propose the payment of supplier bills": "仕入先の請求書の支払を提案する",
  "Propose the payment of open bills of one supplier, as Pay on the Accounts sheet of the Books page: from the drawer, the safe or a bank account, with the date and a transfer fee. An admin or the owner confirms it on a card. One entry posts, and the bills are paid.":
    "「帳簿」のページの「勘定科目」のシートの「支払う」と同じように、1つの仕入先の未払の請求書の支払を提案します。支払元はレジ、金庫または銀行口座で、日付と振込手数料を付けます。管理者またはオーナーがカードで確定します。1つの仕訳を記帳し、請求書は支払済みになります。",
  "Close a month of the books": "帳簿の月を締める",
  "Close a month of the books that has ended, as on the Close sheet of the Books page, when each check of the close passes: the opening entry, a close of each day, no row that waits, the drawer and the count of the safe. The close posts the entries of the month close, and a closed month never opens again. When a check fails, nothing changes. Only for an admin or the owner.":
    "「帳簿」のページの「月締め」のシートと同じように、終わった月の帳簿を締めます。締めのすべての確認が通ったときだけです。開始仕訳、各日の閉店処理、確認待ちの行がないこと、レジと金庫の現金の数です。締めで月締めの仕訳を記帳し、締めた月は二度と開きません。確認が1つでも通らないときは、何も変わりません。管理者またはオーナーだけが使えます。",
  "Propose the close of a business year": "事業年度の締めを提案する",
  "Propose the close of a business year of the books that has ended, as on the Year sheet of the Books page, with the net income and the total assets of its statements. An admin or the owner confirms it on a card. The year closes only when each month is closed, no row waits, and the person accepted each item of its checks. Pantry files no return.":
    "「帳簿」のページの「決算」のシートと同じように、終わった事業年度の帳簿の締めを、決算書の当期純利益と資産合計とともに提案します。管理者またはオーナーがカードで確定します。すべての月が締まっていて、確認待ちの行がなく、確認の各項目を本人が了承したときだけ、年度が締まります。Pantry は申告書を提出しません。",
  "Propose the close of the day": "閉店処理を提案する",
  "Propose the close of the shop's day with the cash that the person counted, on a card that a person confirms. An operator, an admin or the owner who asked confirms it; then the day closes, as on the Close the day sheet.":
    "依頼した人が数えた現金で、ショップの1日の閉店処理をカードで提案します。依頼したオペレーター、管理者、オーナーが確定すると、「閉店処理」のシートと同じようにその日が閉じます。",
  "Change the roster": "シフト表を変更する",
  "Add, change or remove the shift of one person on one date, and add, rename or archive a person of the roster, as on the Hours & roster page. The person who asked confirms a change of the people on a card. Only for an operator, an admin or the owner who asked.":
    "「営業時間とシフト」のページと同じように、1人の1日のシフトを追加、変更、削除し、スタッフの追加、名前の変更、アーカイブをします。スタッフの変更は、依頼した人がカードで確認します。依頼したオペレーター、管理者、オーナーだけが使えます。",
  "Change a logo": "ロゴを変更する",
  "Set the logo of the organisation or of one of its workspaces from an image that the person attached in the chat, as the owner does on the Organisations page. Only for the owner.":
    "オーナーが組織のページで行うように、チャットに添付された画像を組織またはワークスペースのロゴに設定します。オーナーだけが使えます。",
  "Read bake proposals": "焼成の提案を読む",
  "Read the stock level of each fresh product on the Bakes page in Kitchen, and the bake proposals that a fall of the counter stock opened, with their decisions.":
    "Kitchen の「焼成」のページにある、日持ちしない商品ごとの在庫の目安と、店頭の在庫が減って出た焼成の提案を、その判断と一緒に読みます。",
  "Propose a bake or a stock level": "焼成または在庫の目安を提案する",
  "Propose a bake run of a fresh product, which an operator, an admin or the owner approves or rejects, or propose a stock level, which an admin confirms. The agent cannot approve a bake.":
    "日持ちしない商品の焼成の実行を提案し、オペレーター、管理者、またはオーナーが承認か却下をします。または在庫の目安を提案し、管理者が確定します。エージェントは焼成を承認できません。",
  "Verify Kitchen physics on the server":
    "Kitchen の物理シミュレーションをサーバーで検証する",
  "Start, read and cancel a server MuJoCo job that runs a Kitchen schedule with real robot cells and no open page, for an operator, an admin or the owner who asked. A job uses the container seconds of the workspace, inside its monthly limit, and stores verified physics summaries that every member's schedule runs read. It changes no stock, order or device.":
    "依頼したオペレーター、管理者、オーナーのために、サーバーの MuJoCo ジョブを開始、確認、取り消しします。ジョブは実際のロボットのセルで Kitchen のスケジュールを実行し、ページを開く必要はありません。ジョブはワークスペースのコンテナの秒数を毎月の上限の中で使い、検証済みの物理シミュレーションの要約を保存します。すべてのメンバーのスケジュールの実行がその要約を読みます。在庫、注文、デバイスは変更しません。",
  "Read the pages of the person who asked": "依頼した人が見られるページを読む",
  "Read what the pages of the Portal show to the person who asked, for example what waits for a person, the members or the work of the other agents. Each page keeps its lowest role, so a page for an admin stays closed to the other roles. A read changes nothing and never returns a secret.":
    "依頼した人にポータルの各ページが表示する内容を読みます。たとえば、人の対応を待っていること、メンバー、ほかのエージェントの作業です。各ページに必要なロールは変わらないため、管理者用のページはほかのロールには開きません。読むだけで何も変更せず、シークレットを返すことはありません。",
  "Pause a bake run": "焼成の実行を一時停止する",
  "Pause an approved bake run for an operator, an admin or the owner who asked: no next task goes to a cobot, and the run's cobots pause. The agent cannot approve, dispatch or settle.":
    "依頼したオペレーター、管理者、オーナーのために、承認済みの焼成の実行を一時停止します。協働ロボットに次のタスクは送られず、その実行の協働ロボットは一時停止します。エージェントは、承認、タスクの送信、結果の確定ができません。",
  "Resume or stop a bake run": "焼成の実行を再開または停止する",
  "Resume a paused bake run or stop a bake run for good, as staff do on the Bakes page. The operator, the admin or the owner who asked confirms each step on a card: machines move after a resume. The agent cannot approve, dispatch or settle.":
    "ベイクのページでスタッフが行うように、一時停止中の焼成の実行を再開、または実行を完全に停止します。依頼したオペレーター、管理者、オーナーが、各操作をカードで確認します。再開すると機械が動きます。エージェントは、承認、タスクの送信、結果の確定ができません。",
  "Let approved bakes start the devices": "承認した焼成でデバイスを動かす",
  "Let an approved bake start the oven and the cobots of a kitchen, or put the kitchen back in shadow mode. An admin or the owner confirms the start of devices with a passkey or a Google sign-in.":
    "承認した焼成でキッチンのオーブンと協働ロボットを動かす、またはキッチンをシャドーモードに戻します。デバイスを動かす変更は、管理者またはオーナーがパスキーまたはGoogleログインで確認します。",
  "Plan production in the shared plan": "共有の計画で製造を計画する",
  "Change quantities in the shared production draft. Accepting the plan requires production request access.":
    "共有の製造計画の下書きで数量を変更します。計画の受付には製造依頼を進める権限が必要です。",
  "Move a workflow canvas object": "ワークフローのキャンバスの要素を動かす",
  "Change one existing workflow object's shared position within the canvas bounds.":
    "既存のワークフローの要素1つの共有の位置を、キャンバスの範囲内で変更します。",
  "Edit the shared email draft": "共有のメールの下書きを編集する",
  "Read the organisation's shared email draft and replace exact passages in it. This sends no email.":
    "組織の共有のメールの下書きを読み、指定した文章を置き換えます。メールは送信しません。",
  "Run the agent of a mailbox or a WhatsApp number":
    "メールボックスやWhatsAppの番号のエージェントを動かす",
  "Turn the agent of a connected mailbox or WhatsApp number on and off, with the access that it needs, choose the agent and its limits, let a stopped agent work again, look for new mail now, start a mailbox again after its connection broke, and link a mail sender to a supplier, as a person does in the Inbox and on the Integrations page. A person confirms each step on a card, and signs in again to turn an agent on or to change its limits. It removes no connection. Only for a person who may do this on the page.":
    "人が「受信トレイ」や「連携」のページで行うように、接続済みのメールボックスまたはWhatsAppの番号のエージェントを、必要なアクセスとともにオン・オフし、担当のエージェントと上限を選び、止まったエージェントを再開し、新着メールを今すぐ確認し、接続が切れたメールボックスを再開し、メールの送信者を仕入れ先に紐付けます。各操作は人がカードで確認し、エージェントをオンにするときと上限を変えるときは、もう一度サインインします。接続の削除は行いません。ページで同じ操作ができる人だけが対象です。",
  "Pause mail rules and hand over WhatsApp conversations":
    "メールのルールの一時停止とWhatsAppの会話の引き継ぎ",
  "Pause and resume the rules that sort the mail of a mailbox, correct the result of a rule for one message, and take over, return to the agent or close a WhatsApp conversation, as a person does in the Inbox. A person confirms each step on a card. It writes no rule, sends no message and reads no mail. Only for a person who may do this on the page.":
    "人が「受信トレイ」で行うように、メールボックスのメールを仕分けるルールを一時停止・再開し、1通のメールに対するルールの判定を訂正し、WhatsAppの会話を引き継ぐ・エージェントに戻す・終了します。各操作は人がカードで確認します。ルールの作成、メッセージの送信、メールの読み取りは行いません。ページで同じ操作ができる人だけが対象です。",
  "Run a test of the agents": "エージェントのテストを実行する",
  "Start and cancel a run of an accepted test of the mailbox agent, as a person does on the Tests page. A run answers synthetic messages only: it reads no mailbox and sends nothing. It uses tokens of the mailbox's daily budget, and a person confirms each run on a card. Only for a person who may do this on the page.":
    "人が「テスト」のページで行うように、承認済みのメールボックスエージェントのテストの実行を開始・取り消しします。実行は作成したメッセージにだけ回答し、メールボックスを読まず、何も送信しません。メールボックスの1日の予算のトークンを使い、実行のたびに人がカードで確認します。このページで同じ操作ができる人に限ります。",
  "Reject or detach related Cases": "関連する作業を却下・解除する",
  "Reject a suggested Case or detach an attached Case that Pantry found for the same matter as another Case, as a person does under Related Cases on the Access and data flow page. The mail agent then has less context of that matter, and a person confirms each decision on a card. It attaches no Case: a person confirms a related Case on the page. Only for a person who may do this on the page.":
    "人が「アクセスとデータの流れ」のページの「関連する作業」で行うように、Pantryが同じ件として見つけた作業のうち、候補を却下し、関連付け済みの作業を解除します。メールエージェントがその件で使う文脈は減り、決定のたびに人がカードで確認します。作業の関連付けは行いません。関連する作業の確認は、人がページで行います。このページで同じ操作ができる人に限ります。",
  "Send a reply of a person from a mailbox": "メールボックスから人の返信を送信",
  "Send one reply that the person asked for to the sender of a mail thread, from a mailbox that the Organisation connected, as a person does in the Inbox. The person who asked reads the reply on a card and confirms it before it leaves. Only for a person who may send from that mailbox on the page, and only in a chat that has the right to propose replies for that mailbox.":
    "人が「受信トレイ」で行うように、組織が接続したメールボックスから、メールのスレッドの差出人へ、依頼された返信を1通送信します。依頼した本人がカードで返信を読み、確認してから送信されます。そのメールボックスからページで送信できる人に限り、かつ、そのメールボックスの返信を提案する権限があるチャットに限ります。",
  "Propose governed commerce actions": "販売の変更を提案する",
  "Prepare a governed commerce action without executing its effect.":
    "承認が必要な販売の操作を準備します。その操作は実行しません。",
  "Publish a catalogue listing": "カタログの商品を公開する",
  "Publish an approved catalogue listing to its selected sales channel.":
    "承認済みのカタログの商品を、選んだ販売チャネルに公開します。",
  "Update a product description": "商品説明を更新する",
  "Apply one approved reviewed description to an exact Kiji Checkout product.":
    "確認して承認した説明1件を、指定した Kiji Checkout の商品に適用します。",
  "Cancel a customer order": "お客様の注文をキャンセルする",
  "Cancel an approved customer order at its connected commerce provider.":
    "承認済みのお客様の注文を、接続した販売サービスでキャンセルします。",
  "Attach fulfillment tracking": "配送の追跡情報を追加する",
  "Attach approved tracking details to a fulfillment.":
    "承認済みの追跡情報を配送に追加します。",
  "Change a listed price": "掲載中の価格を変更する",
  "Change the price of one listed offer, within the movement the merchant allowed.":
    "掲載中の商品1件の価格を、ショップが許可した変動の範囲で変更します。",
  "Update a commerce record": "販売の記録を更新する",
  "Update approved fields on an exact commerce record.":
    "指定した販売の記録で、承認済みのフィールドを更新します。",
  "Create a commerce relationship": "販売の関係を作成する",
  "Connect exact commerce records through an approved relationship.":
    "承認済みの関係で、指定した販売の記録どうしをつなぎます。",
  "Delete a commerce relationship": "販売の関係を削除する",
  "Remove an approved relationship between exact commerce records.":
    "指定した販売の記録のあいだの、承認済みの関係を削除します。",
  "Replace a commerce relationship endpoint":
    "販売の関係のつなぎ先を置き換える",
  "Replace one endpoint of an exact commerce relationship in one governed mutation.":
    "指定した販売の関係のつなぎ先1つを、承認が必要な1回の変更で置き換えます。",
  "Add a commerce-list entry": "販売リストに項目を追加する",
  "Add an approved record to an exact commerce list.":
    "指定した販売リストに、承認済みの記録を追加します。",
  "Update a commerce-list entry": "販売リストの項目を更新する",
  "Update approved fields on an exact commerce-list entry.":
    "指定した販売リストの項目で、承認済みのフィールドを更新します。",
  "Remove a commerce-list entry": "販売リストの項目を削除する",
  "Remove an exact record from an approved commerce list.":
    "承認済みの販売リストから、指定した記録を削除します。",
  "Publish a saved commerce view": "保存した販売のビューを公開する",
  "Publish the current presentation of an exact saved commerce view.":
    "指定した保存済みの販売のビューの、現在の表示を公開します。",
  "Read the agent workspace": "エージェントのワークスペースを読む",
  "Query the immutable workspace revision assigned to the agent turn.":
    "エージェントのターンに割り当てられた、変更できないワークスペースのバージョンを照会します。",
  "Read supplier payouts": "仕入れ先への支払いを読む",
  "Read supplier payables, payouts, and their masked destinations.":
    "仕入れ先への買掛金、支払い、伏せ字にした振込先を読みます。",
  "Propose a supplier payout": "仕入れ先への支払いを提案する",
  "Prepare a supplier payout plan for approval without submitting it.":
    "仕入れ先への支払いの計画を、承認のために準備します。送信はしません。",
  "Submit an approved supplier payout":
    "承認済みの仕入れ先への支払いを送信する",
  "Send an approved supplier payout to its certified provider rail.":
    "承認済みの仕入れ先への支払いを、認定された決済サービスの経路に送ります。",
  "Propose supplier bank details": "仕入れ先の口座情報を提案する",
  "Record proposed bank details for a supplier without activating them.":
    "仕入れ先の口座情報の提案を記録します。有効にはしません。",
  "Activate supplier bank details": "仕入れ先の口座情報を有効にする",
  "Put proposed supplier bank details into force as the account payouts reach.":
    "提案された仕入れ先の口座情報を、支払いの振込先として有効にします。",
  "Transcribe spoken commands": "話したコマンドを文字にする",
  "Turn a member's spoken command into chat text, on the shop's Mac or on Workers AI.":
    "メンバーが話したコマンドを、ショップの Mac または Workers AI で、チャットのテキストにします。",

  "Read product records": "商品の記録を読む",
  "Read prices": "価格を読む",
  "Read stock levels": "在庫量を読む",
  "Read production requests": "製造依頼を読む",
  "Read purchase requests": "発注依頼を読む",
  "Read customer orders": "お客様の注文を読む",
  "Read payments": "決済を読む",
  "Read shipments": "配送を読む",
  "Read stock policies": "在庫のルールを読む",
  "Read recipes": "レシピを読む",
  "Read suppliers": "仕入れ先を読む",

  "Read product names and descriptions to answer in the Slack channel, where everyone sees the answer.":
    "Slack チャンネルで答えるために、商品名と説明を読みます。チャンネルの全員が答えを見ます。",
  "Read product names and descriptions in drafts, Portal chats and direct messages.":
    "下書き、Portal のチャット、ダイレクトメッセージで、商品名と説明を読みます。",
  "Read the prices and availability of products to answer in the Slack channel, where everyone sees the answer.":
    "Slack チャンネルで答えるために、商品の価格と在庫の有無を読みます。チャンネルの全員が答えを見ます。",
  "Read the prices and availability of products in Portal chats and direct messages.":
    "Portal のチャットとダイレクトメッセージで、商品の価格と在庫の有無を読みます。",
  "Read how much stock each location holds to answer in the Slack channel, where everyone sees the answer.":
    "Slack チャンネルで答えるために、各場所の在庫量を読みます。チャンネルの全員が答えを見ます。",
  "Read how much stock each location holds in Portal chats and direct messages.":
    "Portal のチャットとダイレクトメッセージで、各場所の在庫量を読みます。",
  "Read the items, quantities, suppliers and dates of purchase requests to answer in the Slack channel, where everyone sees the answer.":
    "Slack チャンネルで答えるために、発注依頼の品目、数量、仕入れ先、日付を読みます。チャンネルの全員が答えを見ます。",
  "Read the items, quantities, suppliers and dates of purchase requests in Portal chats and direct messages.":
    "Portal のチャットとダイレクトメッセージで、発注依頼の品目、数量、仕入れ先、日付を読みます。",
  "Read the products, quantities and dates of production requests to answer in the Slack channel, where everyone sees the answer.":
    "Slack チャンネルで答えるために、製造依頼の商品、数量、日付を読みます。チャンネルの全員が答えを見ます。",
  "Read the products, quantities and dates of production requests. Every role sees the shared production plan, so the agent reads the plan only when every role may read the requests.":
    "製造依頼の商品、数量、日付を読みます。共有の製造計画はすべてのロールが見るため、エージェントが計画を読めるのは、すべてのロールが依頼を読める場合だけです。",
  "Read customer orders in Portal chats and direct messages, with any customer details on each order. This does not open them to a Slack channel.":
    "Portal のチャットとダイレクトメッセージで、各注文のお客様の情報も含めて、お客様の注文を読みます。Slack チャンネルには公開しません。",
  "Read payments and their results in Portal chats and direct messages, with any customer details on each payment. This does not open them to a Slack channel.":
    "Portal のチャットとダイレクトメッセージで、各決済のお客様の情報も含めて、決済とその結果を読みます。Slack チャンネルには公開しません。",
  "Read shipments and their delivery status in Portal chats and direct messages, with any customer details on each shipment. This does not open them to a Slack channel.":
    "Portal のチャットとダイレクトメッセージで、各配送のお客様の情報も含めて、配送とその状況を読みます。Slack チャンネルには公開しません。",
  "Read reorder points and low stock flags in Portal chats and direct messages. This does not open them to a Slack channel.":
    "Portal のチャットとダイレクトメッセージで、発注点と在庫僅少の表示を読みます。Slack チャンネルには公開しません。",
  "Read recipes, their ingredients and batch yields, and the names of stock items, in Portal chats and direct messages. This does not open them to a Slack channel.":
    "Portal のチャットとダイレクトメッセージで、レシピ、その材料と1回の仕込みの出来高、在庫品目の名前を読みます。Slack チャンネルには公開しません。",
  "Read suppliers, their contacts, delivery times and purchasing notes in Portal chats and direct messages. This does not open them to a Slack channel.":
    "Portal のチャットとダイレクトメッセージで、仕入れ先、その連絡先、納品の時間、仕入れのメモを読みます。Slack チャンネルには公開しません。",

  "Prepare a change to a price, a listing, a product description, fulfilment tracking or an order cancellation in this shop. Kiji Pantry makes no change until an owner or admin approves it, each time.":
    "このショップの価格、掲載、商品説明、配送の追跡情報、注文のキャンセルの変更を準備します。オーナーまたは管理者が毎回承認するまで、Kiji Pantry は何も変更しません。",
});
