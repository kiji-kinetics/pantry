import { encodeBase64 } from "@kiji-kinetics/std";

export class TestSecretsStoreSecret {
  constructor(private readonly value: string) {}

  async get(): Promise<string> {
    return this.value;
  }
}

export function testRoot(fill: number): TestSecretsStoreSecret {
  return new TestSecretsStoreSecret(
    encodeBase64(new Uint8Array(32).fill(fill)),
  );
}
