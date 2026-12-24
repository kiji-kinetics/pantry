import type { AiBalanceView } from "@kiji-kinetics/control-api/portal/ai-balance";
import { minorOf } from "../prices/charge";
import type { AiWallet } from "../wallet/wallet-store";

/** The balance as the page, the agent and the staff route give it. */
export function aiBalanceView(wallet: AiWallet | null): AiBalanceView {
  return {
    balance:
      wallet === null
        ? null
        : {
            state: wallet.state,
            currency: wallet.currency,
            leftMinor: minorOf(wallet.leftMicro, wallet.currency),
            totalMinor: minorOf(wallet.totalMicro, wallet.currency),
          },
  };
}
