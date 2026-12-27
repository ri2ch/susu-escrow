import { Address, StrKey, encodeMuxedContractAddress } from "@stellar/stellar-sdk";

export interface MuxedBreakdown {
  wAddress: string;
  baseContractId: string;
  muxedId: string;
  isValid: boolean;
  addressType: string;
}

/**
 * Computes a real Stellar Protocol 30 (CAP-84 / SEP-23) W... muxed contract deposit address
 * from a C... Soroban contract ID and a uint64 invoice ID.
 */
export function computeMuxedDepositAddress(contractId: string, invoiceId: number | string): string {
  const idStr = String(invoiceId);
  if (!StrKey.isValidContract(contractId)) {
    throw new Error("Invalid Soroban contract ID (expected C... strkey).");
  }
  if (!/^\d+$/.test(idStr)) {
    throw new Error("Invoice ID must be a non-negative uint64 integer.");
  }
  return encodeMuxedContractAddress(contractId, idStr);
}

/**
 * Decodes a W... muxed contract address back into its C... base contract ID and uint64 muxed ID.
 */
export function decodeMuxedBreakdown(wAddress: string): MuxedBreakdown | null {
  if (!StrKey.isValidMuxedContract(wAddress)) {
    return null;
  }
  const bytes = StrKey.decodeMuxedContract(wAddress);
  if (bytes.length !== 40) {
    return null;
  }
  const contractBytes = bytes.slice(0, 32);
  const idView = new DataView(bytes.buffer, bytes.byteOffset + 32, 8);
  const muxedId = idView.getBigUint64(0, false).toString();
  const baseContractId = StrKey.encodeContract(contractBytes);
  const parsed = Address.fromString(wAddress);
  return {
    wAddress,
    baseContractId,
    muxedId,
    isValid: true,
    addressType: parsed.type,
  };
}

export function isValidAccountAddress(addr: string): boolean {
  return StrKey.isValidEd25519PublicKey(addr.trim());
}

export function isValidContractAddress(addr: string): boolean {
  return StrKey.isValidContract(addr.trim());
}

export function isValidMuxedContractAddress(addr: string): boolean {
  return StrKey.isValidMuxedContract(addr.trim());
}

export function formatStroopsToXlm(stroops: string | bigint | number): string {
  const val = typeof stroops === "bigint" ? stroops : BigInt(Math.trunc(Number(stroops) || 0));
  const sign = val < 0n ? "-" : "";
  const abs = val < 0n ? -val : val;
  const whole = abs / 10_000_000n;
  const frac = (abs % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  const formattedWhole = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${sign}${formattedWhole}.${frac}` : `${sign}${formattedWhole}.00`;
}

export function parseXlmToStroops(xlmInput: string): bigint {
  const cleaned = xlmInput.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{0,7})?$/.test(cleaned)) {
    throw new Error("Enter a valid positive XLM amount (up to 7 decimal places).");
  }
  const [wholePart, fracPart = ""] = cleaned.split(".");
  const paddedFrac = fracPart.padEnd(7, "0").slice(0, 7);
  return BigInt(wholePart) * 10_000_000n + BigInt(paddedFrac);
}

export function shortAddress(addr: string, start = 6, end = 6): string {
  if (!addr || addr.length <= start + end + 3) return addr;
  return `${addr.slice(0, start)}...${addr.slice(-end)}`;
}
