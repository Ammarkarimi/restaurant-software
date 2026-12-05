import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateBill } from "../billing";
import { amountCredit, creditedQuantities, dishesCredit, fullCredit } from "../credit-notes";

const rules = { taxMode: "gst", pricesIncludeTax: false, serviceChargePercent: 0, roundOff: true };
const items = [
  { itemId: "a", name: "Paneer Tikka", variant: null, price: 280, quantity: 2, taxRate: 5 },
  { itemId: "b", name: "Beer", variant: null, price: 300, quantity: 1, taxRate: 20, taxKind: "vat" },
];

test("whole bill credit matches the bill", () => {
  const bill = calculateBill(items, rules, null, { charges: [{ name: "Packing", amount: 20, taxRate: 5 }] });
  const c = fullCredit(bill);
  assert.equal(c.total, bill.total);
  assert.deepEqual(c.taxLines, bill.taxLines);
});

test("dishes credit takes the bill's discount share and leaves out charges", () => {
  const bill = calculateBill(items, rules, { type: "amount", value: 86 }, { charges: [{ name: "Packing", amount: 20, taxRate: 5 }] }); // 10% of 860
  const c = dishesCredit([{ ...items[0], quantity: 1 }], rules, bill);
  // 280 − 10% = 252, + 5% GST = 264.60 → rounded 265
  assert.equal(c.taxable, 252);
  assert.equal(c.tax, 12.6);
  assert.equal(c.total, 265);
});

test("liquor in a credit note stays VAT", () => {
  const bill = calculateBill(items, rules);
  const c = dishesCredit([items[1]], rules, bill);
  assert.deepEqual(c.taxLines.map((l) => [l.kind ?? "gst", l.rate, l.tax]), [["vat", 20, 60]]);
});

test("amount credit splits tax in proportion", () => {
  const bill = calculateBill([{ price: 1000, quantity: 1, taxRate: 5 }], { ...rules, roundOff: false }); // 1050
  const c = amountCredit(105, bill);
  assert.equal(c.total, 105);
  assert.equal(c.tax, 5);
  assert.equal(c.taxable, 100);
});

test("dishes already credited are counted", () => {
  const done = creditedQuantities([{ lines: JSON.stringify([{ itemId: "a", quantity: 1 }]) }, { lines: JSON.stringify([{ itemId: "a", quantity: 1 }, { itemId: "b", quantity: 1 }]) }]);
  assert.equal(done.get("a"), 2);
  assert.equal(done.get("b"), 1);
});
