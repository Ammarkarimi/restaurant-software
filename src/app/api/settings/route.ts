import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAdmin, withAuth } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { getSettings, publicSettings } from "@/lib/settings";
import { billTemplateSchema } from "@/lib/bill-template";
import { TAX_MODES } from "@/lib/utils";
import { parseAlertRules } from "@/lib/alert-rules";
import { randomBytes } from "node:crypto";

export async function GET() {
  return withAuth(async (user) => NextResponse.json({ settings: publicSettings(await getSettings(), { admin: user.role === "admin" }) }));
}

const optional = (max: number) => z.string().trim().max(max).nullable().optional();

const schema = z
  .object({
    restaurantName: z.string().trim().min(1, "Restaurant name is required").max(120),
    legalName: optional(160),
    address: optional(300),
    city: optional(80),
    phone: optional(40),
    email: z.string().trim().email("Email is not valid").or(z.literal("")).nullable().optional(),
    gstin: optional(20),
    fssai: optional(20),
    currency: z.string().trim().length(3, "Use a 3-letter currency code like INR"),
    timezone: z.string().trim().min(1).max(60),
    taxMode: z.enum(TAX_MODES),
    taxName: z.string().trim().min(1).max(20),
    defaultTaxRate: z.coerce.number().min(0).max(100),
    pricesIncludeTax: z.boolean(),
    serviceChargePercent: z.coerce.number().min(0).max(50),
    packingCharge: z.coerce.number().min(0).max(100_000),
    deliveryCharge: z.coerce.number().min(0).max(100_000),
    roundOff: z.boolean(),
    billPrefix: z.string().trim().max(12),
    upiId: z
      .string()
      .trim()
      .max(80)
      .regex(/^$|^[\w.\-]{2,}@[\w.\-]{2,}$/, "UPI ID looks like name@bank")
      .nullable()
      .optional(),
    loyaltyEnabled: z.boolean(),
    loyaltyEarnPercent: z.coerce.number().min(0).max(100),
    loyaltyMinRedeem: z.coerce.number().int().min(0).max(1_000_000),
    qrMenuEnabled: z.boolean(),
    qrOrderingEnabled: z.boolean(),
    kitchenStations: z
      .array(z.string().trim().min(1, "A station needs a name").max(30))
      .max(12, "At most 12 stations")
      .refine((a) => new Set(a.map((x) => x.toLowerCase())).size === a.length, "Two stations have the same name")
      .transform((a) => JSON.stringify(a)),
    deliveryRiders: z
      .array(z.object({ name: z.string().trim().min(1, "A rider needs a name").max(40), phone: z.string().trim().max(20).default("") }))
      .max(50)
      .transform((a) => JSON.stringify(a)),
    appCommission: z
      .record(z.string().max(20), z.coerce.number().min(0).max(60))
      .transform((o) => JSON.stringify(o)),
    onlineOrderingEnabled: z.boolean(),
    onlineDeliveryEnabled: z.boolean(),
    onlineMinOrder: z.coerce.number().min(0).max(100_000),
    onlineBookingEnabled: z.boolean(),
    googleReviewUrl: z
      .string()
      .trim()
      .max(300)
      .url("Paste the full link, starting with https://")
      .refine((u) => /^https?:\/\//i.test(u), "Paste the full link, starting with https://")
      .or(z.literal(""))
      .nullable(),
    billTemplate: billTemplateSchema,
    sacCode: z.string().trim().regex(/^\d{4,8}$/, "SAC / HSN code is 4 to 8 digits"),
    alertPhone: z.string().trim().max(20).regex(/^$|^[+\d][\d\s-]{8,18}$/, "Enter the WhatsApp number with 10 digits").nullable(),
    alertEmail: z.string().trim().email("Email is not valid").or(z.literal("")).nullable(),
    alertRules: z
      .object({
        billChanged: z.boolean(),
        kotCancel: z.boolean(),
        discount: z.boolean(),
        discountPercent: z.coerce.number().min(1).max(100),
        paymentMode: z.boolean(),
        cashShort: z.boolean(),
        cashShortAmount: z.coerce.number().min(0).max(1_000_000),
        includeManagers: z.boolean(),
      })
      .partial()
      .transform((o) => JSON.stringify(o)),
    dailyReportEnabled: z.boolean(),
    // Keys are write-only: send a value to save it, null to remove it, leave out to keep it.
    razorpayKeyId: z.string().trim().max(60).regex(/^$|^rzp_(live|test)_\w+$/, "The Key ID starts with rzp_live_ or rzp_test_").nullable(),
    razorpayKeySecret: z.string().trim().max(100).nullable(),
    razorpayWebhookSecret: z.string().trim().max(100).nullable(),
    aggregatorEnabled: z.boolean(),
    aggregatorAutoAccept: z.boolean(),
    urbanpiperUser: z.string().trim().max(100).nullable(),
    urbanpiperApiKey: z.string().trim().max(200).nullable(),
    pincode: z.string().trim().regex(/^$|^\d{6}$/, "PIN code has 6 digits").nullable(),
    kotPrinting: z.enum(["device", "station"]),
    lanKitchen: z.boolean(),
    einvoiceEnabled: z.boolean(),
    einvoiceMode: z.enum(["manual", "api"]),
    einvoiceApiUrl: z.string().trim().max(200).regex(/^$|^https:\/\/[\w.-]+(:\d+)?(\/[\w./-]*)?$/, "The API address starts with https://").nullable(),
    einvoiceClientId: z.string().trim().max(100).nullable(),
    einvoiceClientSecret: z.string().trim().max(200).nullable(),
    einvoiceUsername: z.string().trim().max(100).nullable(),
    einvoicePassword: z.string().max(200).nullable(),
    einvoicePublicKey: z.string().trim().max(5000).nullable(),
  })
  .partial();

const NULLABLE = new Set(["legalName", "address", "city", "phone", "email", "gstin", "fssai", "upiId", "googleReviewUrl", "alertPhone", "alertEmail", "razorpayKeyId", "razorpayKeySecret", "razorpayWebhookSecret", "urbanpiperUser", "urbanpiperApiKey", "pincode", "einvoiceApiUrl", "einvoiceClientId", "einvoiceClientSecret", "einvoiceUsername", "einvoicePassword", "einvoicePublicKey"]);

export async function PATCH(request: NextRequest) {
  return withAdmin(async (user) => {
    const body = schema.parse(await request.json());
    if (body.timezone) {
      try {
        new Intl.DateTimeFormat("en", { timeZone: body.timezone });
      } catch {
        body.timezone = undefined;
      }
    }
    const current = await getSettings();
    const { billTemplate, ...rest } = body;
    // Optional details cleared in the form are stored as empty (null); required text such as the bill prefix may be "".
    const blankToNull = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v === "" && NULLABLE.has(k) ? null : v]));
    const updated = await prisma.restaurantSettings.update({
      where: { id: current.id },
      data: {
        ...blankToNull,
        ...(rest.currency && { currency: rest.currency.toUpperCase() }),
        ...(billTemplate && { billTemplate: JSON.stringify(billTemplate) }),
        ...(rest.alertRules && { alertRules: JSON.stringify({ ...parseAlertRules(current.alertRules), ...JSON.parse(rest.alertRules) }) }),
        // Zomato / Swiggy: the secret webhook address is made the first time it is switched on.
        ...(rest.aggregatorEnabled && !current.aggregatorToken && { aggregatorToken: randomBytes(18).toString("base64url") }),
        // New e-invoice API details: sign in again next time.
        ...((rest.einvoiceApiUrl !== undefined || rest.einvoiceClientId !== undefined || rest.einvoiceClientSecret !== undefined || rest.einvoiceUsername !== undefined || rest.einvoicePassword !== undefined || rest.einvoicePublicKey !== undefined) && { einvoiceToken: null, einvoiceSek: null, einvoiceTokenExpiry: null }),
      },
    });
    const keys = Object.keys(rest);
    const what = [
      billTemplate && "bill design",
      keys.some((k) => k.startsWith("alert") || k === "dailyReportEnabled") && "owner alerts",
      keys.some((k) => k.startsWith("razorpay")) && "Razorpay UPI",
      keys.some((k) => k.startsWith("aggregator") || k.startsWith("urbanpiper")) && "Zomato / Swiggy link",
      keys.some((k) => !/^(alert|dailyReport|razorpay|aggregator|urbanpiper)/.test(k)) && "restaurant details",
    ]
      .filter(Boolean)
      .join(", ");
    await logActivity(user, "Changed settings", what || undefined);
    return NextResponse.json({ settings: publicSettings(updated, { admin: true }) });
  });
}
