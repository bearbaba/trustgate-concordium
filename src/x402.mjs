// x402 payment over Concordium sponsored transactions (testnet).
// Buyer signs a V1 sponsored transfer naming the facilitator as fee payer;
// the facilitator verifies, co-signs (sponsors) and submits. The buyer
// never pays network fees — the seller-side facilitator does.
import { ExactConcordiumScheme as ClientScheme } from '@x402/concordium/exact/client';
import { ExactConcordiumScheme as FacilitatorScheme } from '@x402/concordium/exact/facilitator';
import { toConcordiumFacilitatorSigner, CONCORDIUM_TESTNET_CAIP2 } from '@x402/concordium';
import { AccountAddress } from '@concordium/web-sdk';

const GRPC = { host: 'grpc.testnet.concordium.com', port: 20000, useTls: true };

export function buildRequirements({ payTo, amountMicro, feePayer }) {
  return {
    scheme: 'exact',
    network: CONCORDIUM_TESTNET_CAIP2,
    asset: 'CCD',
    amount: String(amountMicro),
    payTo,
    maxTimeoutSeconds: 600,
    extra: { feePayer },
  };
}

/**
 * Settle one x402 payment. Returns { txHash, payer, verify }.
 * buyer/facilitator: objects from chain.accountForCred().
 */
export async function payWithX402({ buyer, facilitator, payTo, amountMicro }) {
  const requirements = buildRequirements({ payTo, amountMicro, feePayer: facilitator.address });

  const client = new ClientScheme({
    accountAddress: AccountAddress.fromBase58(buyer.address),
    signer: buyer.signer,
  });
  const created = await client.createPaymentPayload(2, requirements);
  const paymentPayload = { x402Version: 2, accepted: requirements, payload: created.payload };

  const facilitatorSigner = toConcordiumFacilitatorSigner(facilitator.address, facilitator.signer, {
    ...GRPC,
    network: CONCORDIUM_TESTNET_CAIP2,
  });
  const facilitatorScheme = new FacilitatorScheme({
    signer: facilitatorSigner,
    requireFinalization: true,
    finalizationTimeoutMs: 120000,
  });

  const verify = await facilitatorScheme.verify(paymentPayload, requirements);
  if (!verify.isValid) {
    throw new Error(`x402 verify failed: ${verify.invalidReason ?? ''} ${verify.invalidMessage ?? ''}`);
  }
  const settle = await facilitatorScheme.settle(paymentPayload, requirements);
  if (!settle.success) {
    throw new Error(`x402 settle failed: ${settle.errorReason ?? ''} ${settle.errorMessage ?? ''}`);
  }
  return { txHash: settle.transaction, payer: settle.payer ?? buyer.address, verify };
}
