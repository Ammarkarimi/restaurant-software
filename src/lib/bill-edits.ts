// What an owner / manager changed on a paid bill (Order → ⋯ → Edit bill). Shared by the server
// (activity history, CSV) and the Bill edits report, so a change reads the same everywhere.

export type BillChangeKind = "price" | "quantity" | "removed" | "added" | "discount";

export interface BillChange {
  /** Missing on edits saved before whole-bill editing existed: those were all price changes. */
  kind?: BillChangeKind;
  name: string;
  variant: string | null;
  /** price: the dish's quantity. Others: the unit price. */
  quantity?: number;
  price?: number;
  /** price / discount: amounts. quantity / removed / added: quantities. */
  before: number;
  after: number;
}

export const CHANGE_LABEL: Record<BillChangeKind, string> = {
  price: "Price changed",
  quantity: "Quantity changed",
  removed: "Dish removed",
  added: "Dish added",
  discount: "Discount changed",
};

export function changeKind(c: BillChange): BillChangeKind {
  return c.kind ?? "price";
}

/** One line, e.g. "Paneer Tikka: price ₹280 → ₹250" or "Butter Naan (×2) removed". */
export function describeChange(c: BillChange, money: (n: number) => string): string {
  const dish = `${c.name}${c.variant ? ` (${c.variant})` : ""}`;
  switch (changeKind(c)) {
    case "price":
      return `${dish}: price ${money(c.before)} → ${money(c.after)}${c.quantity && c.quantity > 1 ? ` (×${c.quantity})` : ""}`;
    case "quantity":
      return `${dish}: quantity ${c.before} → ${c.after}`;
    case "removed":
      return `${dish} (×${c.before}) removed`;
    case "added":
      return `${dish} ×${c.after} added at ${money(c.price ?? 0)}`;
    case "discount":
      return `Discount ${money(c.before)} → ${money(c.after)}`;
  }
}
