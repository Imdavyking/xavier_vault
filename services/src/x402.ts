// x402 paid routes for AI agents. The buyer signs a token transfer, this service
// verifies and submits it, and the fee goes to the vault, so holders earn it.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { x402Facilitator } from '@x402/core/facilitator';
import {
  decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader,
} from '@x402/core/http';
import { x402ResourceServer, type FacilitatorClient } from '@x402/core/server';
import { createEd25519Signer } from '@x402/stellar';
import { ExactStellarScheme as StellarFacilitator } from '@x402/stellar/exact/facilitator';
import { ExactStellarScheme as StellarServer } from '@x402/stellar/exact/server';

export const NETWORK = 'stellar:testnet';

/** Prices in the settlement token, 7 decimals. */
export const PAID_ROUTES = {
  '/api/x402/report': { amount: '100000', description: 'Vault state, rules and recent agent decisions.' },
  '/api/x402/ask': { amount: '500000', description: 'Ask Xavier a question (?q=).' },
} as const;
export type PaidPath = keyof typeof PAID_ROUTES;

/** Verifies and submits payments in this process, with no third-party service or API key. */
export function localFacilitator(secretKey: string, rpcUrl: string): FacilitatorClient {
  const facilitator = new x402Facilitator().register(
    NETWORK,
    new StellarFacilitator([createEd25519Signer(secretKey, NETWORK)], {
      rpcConfig: { url: rpcUrl },
      maxTransactionFeeStroops: 2_000_000,
    }),
  );
  return {
    verify: (payload, requirements) => facilitator.verify(payload, requirements),
    settle: (payload, requirements) => facilitator.settle(payload, requirements),
    getSupported: async () => facilitator.getSupported() as Awaited<ReturnType<FacilitatorClient['getSupported']>>,
  };
}

export interface PaywallOptions {
  facilitator: FacilitatorClient;
  asset: string;
  payTo: string;
  publicUrl: string;
}

export function paywall({ facilitator, asset, payTo, publicUrl }: PaywallOptions) {
  const server = new x402ResourceServer(facilitator).register(NETWORK, new StellarServer());
  let ready: Promise<void> | undefined;

  /** Runs `work` for a verified payment and releases the result only once it has settled. */
  return async function paid(
    req: IncomingMessage, res: ServerResponse, path: PaidPath, work: () => Promise<unknown>,
  ) {
    ready ??= server.initialize().catch((error) => {
      ready = undefined;
      throw error;
    });
    await ready;
    const route = PAID_ROUTES[path];
    const requirements = await server.buildPaymentRequirements({
      scheme: 'exact', network: NETWORK, payTo, maxTimeoutSeconds: 60,
      price: { asset, amount: route.amount },
    });
    const resource = { url: `${publicUrl}${path}`, description: route.description, mimeType: 'application/json' };

    const demand = async (error?: string) => {
      const required = await server.createPaymentRequiredResponse(requirements, resource, error);
      res.writeHead(402, {
        'content-type': 'application/json',
        'payment-required': encodePaymentRequiredHeader(required),
      });
      res.end(JSON.stringify(required));
    };

    const header = req.headers['payment-signature'];
    if (typeof header !== 'string') return demand();

    let payload;
    try {
      payload = decodePaymentSignatureHeader(header);
    } catch {
      return demand('unreadable payment');
    }
    const matched = server.findMatchingRequirements(requirements, payload);
    if (!matched) return demand('payment does not match the price');
    const verified = await server.verifyPayment(payload, matched);
    if (!verified.isValid) return demand(verified.invalidReason ?? 'payment rejected');

    const result = await work(); // if this throws, nothing is charged
    const settled = await server.settlePayment(payload, matched);
    if (!settled.success) return demand(settled.errorReason ?? 'payment could not be settled');
    res.writeHead(200, {
      'content-type': 'application/json',
      'payment-response': encodePaymentResponseHeader(settled),
    });
    res.end(JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
  };
}
