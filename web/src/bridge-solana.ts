// The Solana half of a CCTP transfer: burn devnet USDC with Stellar as the
// destination. Loaded only when someone picks Solana.
import { StrKey } from '@stellar/stellar-sdk';
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import { Buffer } from 'buffer';
import { api } from './api.ts';
import { forwarderHookData } from './cctp-encoding.ts';

const RPC = 'https://api.devnet.solana.com';
const MINTER = new PublicKey('CCTPV2vPZJS2u2BBsUoscuikbYjnpFmbFsvVuJdgUMQe'); // TokenMessengerMinterV2
const TRANSMITTER = new PublicKey('CCTPV2Sm4AdWt5296sk4P66VBZ7bEhcARwFaaS9YPbeC'); // MessageTransmitterV2
const USDC = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'); // devnet
const TOKEN_PROGRAM = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const FORWARDER = 'CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ';
export const SOLANA_DOMAIN = 5;
const STELLAR_DOMAIN = 27;

interface Wallet {
  publicKey: PublicKey | null;
  connect(): Promise<{ publicKey: PublicKey }>;
  signTransaction(tx: Transaction): Promise<Transaction>;
}

const pda = (program: PublicKey, ...seeds: (string | PublicKey)[]) =>
  PublicKey.findProgramAddressSync(seeds.map((s) => (typeof s === 'string' ? Buffer.from(s) : s.toBuffer())), program)[0];

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n, 0); return b; };
const u64 = (n: bigint) => Buffer.from(new BigUint64Array([n]).buffer);

function units(text: string): bigint {
  const [whole, part = ''] = text.split('.');
  return BigInt(whole) * 1_000_000n + BigInt(part.padEnd(6, '0').slice(0, 6));
}

async function terms(amount: bigint) {
  const quoted = await api<{ finalityThreshold: number; minimumFee: number }[]>(`cctp/fee?domain=${SOLANA_DOMAIN}`).catch(() => []);
  const list = Array.isArray(quoted) ? quoted : [];
  const fast = list.find((q) => q.finalityThreshold === 1000);
  const chosen = fast ?? list.find((q) => q.finalityThreshold === 2000);
  const maxFee = (amount * BigInt(Math.ceil((chosen?.minimumFee ?? 0) * 120)) + 999_999n) / 1_000_000n;
  return { threshold: fast ? 1000 : 2000, maxFee };
}

function injected(): Wallet {
  const w = window as { phantom?: { solana?: Wallet }; solana?: Wallet };
  const wallet = w.phantom?.solana ?? w.solana;
  if (!wallet) throw new Error('No Solana wallet found. On a phone, open this page inside the Phantom app browser.');
  return wallet;
}

const usdcAccount = (owner: PublicKey) => PublicKey.findProgramAddressSync(
  [owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), USDC.toBuffer()], ATA_PROGRAM,
)[0];

export async function connectSolana(): Promise<string> {
  return (await injected().connect()).publicKey.toBase58();
}

export async function solanaBalances(account: string) {
  const connection = new Connection(RPC, 'confirmed');
  const owner = new PublicKey(account);
  const token = usdcAccount(owner);
  const [lamports, info] = await Promise.all([connection.getBalance(owner), connection.getAccountInfo(token)]);
  // No token account yet just means the wallet has never held devnet USDC.
  const usdc = info ? (await connection.getTokenAccountBalance(token)).value.uiAmountString ?? '0' : '0';
  return { usdc, native: String(lamports / 1e9), symbol: 'SOL' };
}

export async function burnSolana(text: string, recipient: string): Promise<string> {
  const wallet = injected();
  const amount = units(text);
  if (amount <= 0n) throw new Error('Enter an amount.');

  const owner = (await wallet.connect()).publicKey;
  const connection = new Connection(RPC, 'confirmed');
  const forwarder = Buffer.from(StrKey.decodeContract(FORWARDER));
  const { threshold, maxFee } = await terms(amount);
  const hook = Buffer.from(forwarderHookData(recipient).slice(2), 'hex');

  const method = new TextEncoder().encode('global:deposit_for_burn_with_hook');
  const discriminator = Buffer.from(await crypto.subtle.digest('SHA-256', method)).subarray(0, 8);
  // Both mint recipient and caller must be the forwarder, or the funds are lost.
  const data = Buffer.concat([
    discriminator, u64(amount), u32(STELLAR_DOMAIN), forwarder, forwarder,
    u64(maxFee), u32(threshold), u32(hook.length), hook,
  ]);

  const message = Keypair.generate(); // account that stores the sent message
  const tokenAccount = usdcAccount(owner);
  const read = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });
  const write = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: true });
  // Order follows DepositForBurnContext in Circle's program.
  const keys = [
    { pubkey: owner, isSigner: true, isWritable: false },
    { pubkey: owner, isSigner: true, isWritable: true }, // pays the message account rent
    read(pda(MINTER, 'sender_authority')),
    write(tokenAccount),
    read(pda(MINTER, 'denylist_account', owner)),
    write(pda(TRANSMITTER, 'message_transmitter')),
    read(pda(MINTER, 'token_messenger')),
    read(pda(MINTER, 'remote_token_messenger', String(STELLAR_DOMAIN))),
    read(pda(MINTER, 'token_minter')),
    write(pda(MINTER, 'local_token', USDC)),
    write(USDC),
    { pubkey: message.publicKey, isSigner: true, isWritable: true },
    read(TRANSMITTER),
    read(MINTER),
    read(TOKEN_PROGRAM),
    read(SystemProgram.programId),
    read(pda(MINTER, '__event_authority')),
    read(MINTER),
  ];

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const tx = new Transaction({ feePayer: owner, blockhash, lastValidBlockHeight })
    .add(new TransactionInstruction({ programId: MINTER, keys, data }));
  // Catch a bad transaction before asking the user to sign it.
  const check = await connection.simulateTransaction(tx);
  if (check.value.err) {
    const why = check.value.logs?.filter((l) => /error/i.test(l)).pop() ?? JSON.stringify(check.value.err);
    throw new Error(`Solana rejected the transfer: ${why}. Check you have devnet SOL and devnet USDC.`);
  }
  const signed = await wallet.signTransaction(tx);
  signed.partialSign(message);
  const signature = await connection.sendRawTransaction(signed.serialize());
  const result = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight });
  if (result.value.err) throw new Error(`The burn failed: ${JSON.stringify(result.value.err)}`);
  return signature;
}
