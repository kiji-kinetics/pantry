import {
  applyAiPaymentForOrganisation,
  markAiWalletToldForOrganisation,
  openAiWalletForOrganisation,
  readAiUseForOrganisation,
  readAiWalletForOrganisation,
  storeAiUseForOrganisation,
  type OrganisationBillingRpc,
} from "@kiji-kinetics/area-billing/server/meter/organisation-part";
import { OrganisationActorBase } from "./organisation-actor-base";

type Input<Method extends keyof OrganisationBillingRpc> = Parameters<
  OrganisationBillingRpc[Method]
>[0];

/** The billing layer of the Organisation Actor: the use of Kiji AI and its wallet (BIL-01). */
export abstract class OrganisationBillingActor
  extends OrganisationActorBase
  implements OrganisationBillingRpc
{
  async storeAiUse({ organisationId, use }: Input<"storeAiUse">) {
    return this.command(
      organisationId,
      storeAiUseForOrganisation.bind(null, this.ctx.storage, use),
    );
  }

  async readAiUse({ organisationId, window }: Input<"readAiUse">) {
    return this.command(
      organisationId,
      readAiUseForOrganisation.bind(null, this.ctx.storage, window),
    );
  }

  async readAiWallet({ organisationId }: Input<"readAiWallet">) {
    return this.command(
      organisationId,
      readAiWalletForOrganisation.bind(null, this.ctx.storage),
    );
  }

  async openAiWallet({ organisationId, opening }: Input<"openAiWallet">) {
    return this.command(
      organisationId,
      openAiWalletForOrganisation.bind(null, this.ctx.storage, opening),
    );
  }

  async applyAiPayment({ organisationId, payment }: Input<"applyAiPayment">) {
    return this.command(
      organisationId,
      applyAiPaymentForOrganisation.bind(null, this.ctx.storage, payment),
    );
  }

  async markAiWalletTold({ organisationId, told }: Input<"markAiWalletTold">) {
    return this.command(
      organisationId,
      markAiWalletToldForOrganisation.bind(null, this.ctx.storage, told),
    );
  }
}
