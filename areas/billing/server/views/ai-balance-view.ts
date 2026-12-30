import type { AiBalanceView } from "@kiji-kinetics/control-api/portal/ai-balance";
import { isoTimeOrNull } from "@kiji-kinetics/operations/read";
import { minorOf } from "../prices/charge";
import type { AiWallet } from "../wallet/wallet-store";

export function aiBalanceView(wallet: AiWallet | null) {
  return {
    balance:
      wallet === null
        ? null
        : {
            state: wallet.state,
            currency: wallet.currency,
            leftMinor: minorOf(wallet.leftMicro, wallet.currency),
            totalMinor: minorOf(wallet.totalMicro, wallet.currency),
            amounts: wallet.amounts.map((amount) => ({
              kind: amount.kind,
              leftMinor: minorOf(amount.leftMicro, wallet.currency),
              endsAt: isoTimeOrNull(amount.endsAt),
            })),
            more: false,
          },
  } satisfies AiBalanceView;
}
