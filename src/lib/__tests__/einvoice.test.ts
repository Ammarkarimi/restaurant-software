import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEInvoice, einvoiceProblems, irpDate, parseIrnResponse } from "../einvoice";

const seller = { gstin: "27AABCM1234F1Z5", legalName: "Mehra Hospitality Pvt Ltd", address: "12, FC Road", city: "Pune", pin: "411005" };
const buyer = { gstin: "29AAACB1234C1Z5", legalName: "Acme Foods Pvt Ltd", address: "4 MG Road", city: "Bengaluru", pin: "560001" };

test("a B2B bill becomes a valid e-invoice that adds up to the bill", () => {
  const j = buildEInvoice(
    { type: "INV", number: "SG312", date: "2026-12-05", taxable: 1020, total: 1191, taxLines: [{ rate: 5, taxable: 420, tax: 21 }, { kind: "vat", rate: 20, taxable: 600, tax: 120 }] },
    seller,
    buyer,
    { sacCode: "996331" }
  );
  assert.equal(j.DocDtls.Dt, "05/12/2026");
  assert.equal(j.BuyerDtls.Pos, "27"); // where the restaurant is
  assert.equal(j.BuyerDtls.Stcd, "29");
  assert.equal(j.ItemList.length, 2);
  assert.equal(j.ItemList[0].HsnCd, "996331");
  assert.equal(j.ItemList[0].CgstAmt, 10.5);
  assert.equal(j.ItemList[1].GstRt, 0);
  assert.equal(j.ItemList[1].OthChrg, 120);
  const v = j.ValDtls;
  assert.equal(v.AssVal, 1020);
  assert.equal(v.CgstVal + v.SgstVal, 21);
  // 1020 + 21 + 120 = 1161 → the rest (30) is the bill's rounding; here a made-up total.
  assert.equal(Math.round((v.AssVal + v.CgstVal + v.SgstVal + j.ItemList.reduce((s, i) => s + (i.OthChrg as number), 0) + v.RndOffAmt) * 100) / 100, 1191);
});

test("a credit note refers to its bill", () => {
  const j = buildEInvoice({ type: "CRN", number: "SGCN3", date: "2026-12-06", taxable: 340, total: 357, taxLines: [{ rate: 5, taxable: 340, tax: 17 }], bill: { number: "SG313", date: "2026-12-05" } }, seller, buyer, { sacCode: "996331" });
  assert.equal(j.DocDtls.Typ, "CRN");
  assert.deepEqual(j.RefDtls, { PrecDocDtls: [{ InvNo: "SG313", InvDt: "05/12/2026" }] });
  assert.equal(j.ValDtls.RndOffAmt, 0);
});

test("missing details are listed in plain words", () => {
  const p = einvoiceProblems({ ...seller, pin: "" }, { ...buyer, city: "" }, { type: "INV", number: "1", date: "2026-12-05", taxable: 1, total: 1, taxLines: [] });
  assert.deepEqual(p, ["The restaurant's 6-digit PIN code (Settings → Restaurant)", "The customer's city"]);
  assert.equal(irpDate("2026-01-09"), "09/01/2026");
});

test("IRNs are read back from the IRP's answer, the document number from the signed QR code", () => {
  const qrPayload = Buffer.from(JSON.stringify({ data: JSON.stringify({ DocNo: "SG312", DocTyp: "INV", Irn: "a".repeat(64) }) })).toString("base64url");
  const signedQr = `eyJhbGciOiJSUzI1NiJ9.${qrPayload}.sig`;
  const r = parseIrnResponse([{ AckNo: 112010000000001, AckDt: "2026-12-05 12:00:00", Irn: "A".repeat(64), SignedQRCode: signedQr }, { Irn: "short" }]);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0], { irn: "a".repeat(64), ackNo: "112010000000001", ackDate: "2026-12-05 12:00:00", signedQr, docNumber: "SG312", docType: "INV" });
});

test("IRP encryption: RSA sign-in key and AES session data round-trip, whatever way the key was pasted", async () => {
  const { generateKeyPairSync, privateDecrypt, constants, randomBytes } = await import("node:crypto");
  const { aesDecrypt, aesEncrypt, normalizePem, rsaEncrypt } = await import("../einvoice-api");
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const oneLine = pem.replace(/\n/g, "\\n");
  const bare = pem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  for (const pasted of [pem, oneLine, bare]) {
    assert.match(normalizePem(pasted), /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PUBLIC KEY-----\n$/);
    const sealed = rsaEncrypt(pasted, Buffer.from("secret"));
    assert.equal(privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(sealed, "base64")).toString(), "secret");
  }
  const key = randomBytes(32);
  assert.equal(aesDecrypt(key, aesEncrypt(key, Buffer.from('{"a":1}'))).toString(), '{"a":1}');
  assert.throws(() => rsaEncrypt("not a key", Buffer.from("x")), /public key in Settings/);
});
