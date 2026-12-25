// The hook data Circle's CctpForwarder on Stellar reads to know who gets the USDC:
// 24 zero bytes, version (u32), recipient length (u32), then the recipient strkey.
export function forwarderHookData(recipient: string): `0x${string}` {
  if (!/^[GCM][A-Z2-7]{55,68}$/.test(recipient)) throw new Error('not a Stellar address');
  const text = new TextEncoder().encode(recipient);
  const data = new Uint8Array(32 + text.length);
  new DataView(data.buffer).setUint32(28, text.length);
  data.set(text, 32);
  return `0x${[...data].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
