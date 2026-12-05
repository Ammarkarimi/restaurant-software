// Talks to the Invoice Registration Portal (IRP) directly, with the restaurant's own e-invoice API
// registration (client id / secret, API user, the IRP's public key). Follows the NIC e-invoice API:
//   1. sign in (eivital/v1.04/auth): the password and a fresh 32-byte app key go encrypted with the
//      IRP's RSA public key; the IRP answers with a token and a session key (SEK) encrypted with that app key;
//   2. every request after that is AES-256-ECB encrypted with the SEK, and so is every answer.
// The IRP only accepts calls from IP addresses registered with it.
import { constants, createCipheriv, createDecipheriv, publicEncrypt, randomBytes } from "node:crypto";

export interface EInvoiceApiSettings {
  einvoiceApiUrl: string | null;
  einvoiceClientId: string | null;
  einvoiceClientSecret: string | null;
  einvoiceUsername: string | null;
  einvoicePassword: string | null;
  einvoicePublicKey: string | null;
  einvoiceToken: string | null;
  einvoiceSek: string | null;
  einvoiceTokenExpiry: Date | null;
  gstin: string | null;
}

export class IrpError extends Error {
  constructor(message: string, public codes: string[] = [], public info: unknown = null) {
    super(message);
  }
}

/** The IRP's public key as a clean PEM, however it was pasted (one line, escaped "\n", with or without the header). */
export function normalizePem(text: string): string {
  const body = text
    .replace(/\\n/g, "\n")
    .replace(/-----(BEGIN|END) (RSA )?PUBLIC KEY-----/g, "")
    .replace(/\s+/g, "");
  const rsa = /BEGIN RSA PUBLIC KEY/.test(text);
  const label = rsa ? "RSA PUBLIC KEY" : "PUBLIC KEY";
  return `-----BEGIN ${label}-----\n${body.replace(/(.{64})/g, "$1\n").replace(/\n$/, "")}\n-----END ${label}-----\n`;
}

export function rsaEncrypt(publicKeyPem: string, data: Buffer): string {
  try {
    return publicEncrypt({ key: normalizePem(publicKeyPem), padding: constants.RSA_PKCS1_PADDING }, data).toString("base64");
  } catch {
    throw new IrpError("The IRP public key in Settings doesn't look right. Paste the whole public key file from the e-invoice API portal again.");
  }
}

export function aesEncrypt(key: Buffer, data: Buffer): string {
  const c = createCipheriv("aes-256-ecb", key, null);
  return Buffer.concat([c.update(data), c.final()]).toString("base64");
}

export function aesDecrypt(key: Buffer, base64: string): Buffer {
  const d = createDecipheriv("aes-256-ecb", key, null);
  return Buffer.concat([d.update(Buffer.from(base64, "base64")), d.final()]);
}

function need(s: EInvoiceApiSettings) {
  const missing = [
    !s.einvoiceApiUrl && "API address",
    !s.einvoiceClientId && "client id",
    !s.einvoiceClientSecret && "client secret",
    !s.einvoiceUsername && "API user name",
    !s.einvoicePassword && "API password",
    !s.einvoicePublicKey && "the IRP's public key",
    !s.gstin && "the restaurant's GSTIN",
  ].filter(Boolean);
  if (missing.length) throw new IrpError(`Fill in the e-invoice API details in Settings: ${missing.join(", ")}.`);
}

function base(s: EInvoiceApiSettings) {
  return s.einvoiceApiUrl!.replace(/\/+$/, "");
}

async function call(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    throw new IrpError(`The e-invoice portal could not be reached (${(e as Error).message}). If this keeps happening, the portal may not accept calls from this server's address.`);
  }
  const text = await res.text();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new IrpError(`The e-invoice portal answered ${res.status} without data${text ? `: ${text.slice(0, 120)}` : ""}.`);
  }
}

function errorsOf(r: Record<string, unknown>) {
  const list = (r.ErrorDetails ?? r.errorDetails ?? []) as Array<{ ErrorCode?: string; ErrorMessage?: string }>;
  return { codes: list.map((e) => String(e.ErrorCode ?? "")), message: list.map((e) => `${e.ErrorMessage ?? "Error"}${e.ErrorCode ? ` (${e.ErrorCode})` : ""}`).join("; ") || "The e-invoice portal refused the request." };
}

export interface Session {
  token: string;
  sek: string; // base64 of the decrypted session key
  expiry: Date;
}

/** Signs in to the IRP. The caller saves the session for reuse until it expires. */
export async function signIn(s: EInvoiceApiSettings): Promise<Session> {
  need(s);
  const appKey = randomBytes(32);
  const payload = { UserName: s.einvoiceUsername, Password: s.einvoicePassword, AppKey: appKey.toString("base64"), ForceRefreshAccessToken: true };
  const r = await call(`${base(s)}/eivital/v1.04/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", client_id: s.einvoiceClientId!, client_secret: s.einvoiceClientSecret!, gstin: s.gstin! },
    body: JSON.stringify({ Data: rsaEncrypt(s.einvoicePublicKey!, Buffer.from(JSON.stringify(payload))) }),
  });
  if (String(r.Status) !== "1") {
    const e = errorsOf(r);
    throw new IrpError(`E-invoice sign-in failed: ${e.message}`, e.codes);
  }
  const data = r.Data as { AuthToken: string; Sek: string; TokenExpiry?: string };
  const sek = aesDecrypt(appKey, data.Sek);
  // Token expiry is local time in India; keep 10 minutes in hand.
  const expiry = data.TokenExpiry ? new Date(`${data.TokenExpiry.replace(" ", "T")}+05:30`) : new Date(Date.now() + 5 * 3600_000);
  return { token: data.AuthToken, sek: sek.toString("base64"), expiry: new Date(expiry.getTime() - 10 * 60_000) };
}

function headers(s: EInvoiceApiSettings, session: Session) {
  return { "Content-Type": "application/json", client_id: s.einvoiceClientId!, client_secret: s.einvoiceClientSecret!, gstin: s.gstin!, user_name: s.einvoiceUsername!, AuthToken: session.token };
}

function decrypted(session: Session, r: Record<string, unknown>) {
  return JSON.parse(aesDecrypt(Buffer.from(session.sek, "base64"), String(r.Data)).toString("utf8")) as Record<string, unknown>;
}

export interface IrnAnswer {
  Irn: string;
  AckNo: string;
  AckDt: string;
  SignedQRCode: string | null;
}

/** Registers an e-invoice. An invoice already registered (error 2150) is fetched instead of failing. */
export async function generateIrn(s: EInvoiceApiSettings, session: Session, invoice: object): Promise<IrnAnswer> {
  const key = Buffer.from(session.sek, "base64");
  const r = await call(`${base(s)}/eicore/v1.03/Invoice`, { method: "POST", headers: headers(s, session), body: JSON.stringify({ Data: aesEncrypt(key, Buffer.from(JSON.stringify(invoice))) }) });
  if (String(r.Status) === "1") {
    const d = decrypted(session, r);
    return { Irn: String(d.Irn), AckNo: String(d.AckNo), AckDt: String(d.AckDt), SignedQRCode: (d.SignedQRCode as string) ?? null };
  }
  const e = errorsOf(r);
  if (e.codes.includes("2150")) {
    const info = (r.InfoDtls as Array<{ Desc?: { Irn?: string } }> | undefined)?.[0]?.Desc;
    if (info?.Irn) return getByIrn(s, session, info.Irn);
  }
  throw new IrpError(e.message, e.codes);
}

/** The details of a registered e-invoice, by its IRN. */
export async function getByIrn(s: EInvoiceApiSettings, session: Session, irn: string): Promise<IrnAnswer> {
  const r = await call(`${base(s)}/eicore/v1.03/Invoice/irn/${encodeURIComponent(irn)}`, { method: "GET", headers: headers(s, session) });
  if (String(r.Status) !== "1") {
    const e = errorsOf(r);
    throw new IrpError(e.message, e.codes);
  }
  const d = decrypted(session, r);
  return { Irn: String(d.Irn), AckNo: String(d.AckNo), AckDt: String(d.AckDt), SignedQRCode: (d.SignedQRCode as string) ?? null };
}

/** Cancels an IRN (allowed within 24 hours). Reasons: 1 duplicate, 2 data entry mistake, 3 order cancelled, 4 other. */
export async function cancelIrn(s: EInvoiceApiSettings, session: Session, irn: string, reason: "1" | "2" | "3" | "4", remark: string) {
  const key = Buffer.from(session.sek, "base64");
  const r = await call(`${base(s)}/eicore/v1.03/Invoice/Cancel`, {
    method: "POST",
    headers: headers(s, session),
    body: JSON.stringify({ Data: aesEncrypt(key, Buffer.from(JSON.stringify({ Irn: irn, CnlRsn: reason, CnlRem: remark.slice(0, 100) }))) }),
  });
  if (String(r.Status) !== "1") {
    const e = errorsOf(r);
    throw new IrpError(e.message, e.codes);
  }
  return decrypted(session, r) as { Irn: string; CancelDate: string };
}
