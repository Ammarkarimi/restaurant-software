import type { Metadata } from "next";
import { headers } from "next/headers";
import { Card, CardContent, CardHeader, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Help" };

const STEPS: Array<{ title: string; who?: string; points: string[] }> = [
  {
    title: "1. First-time setup",
    who: "Owner / manager",
    points: [
      "Settings → Restaurant: your name, address, GSTIN and FSSAI number.",
      "Settings → Tax & charges: GST rate (usually 5%), whether menu prices include tax, service charge, packing and delivery charges, round-off.",
      "A fixed-price dish (like a ₹100 thali) while the rest of the menu adds GST: Menu → edit the dish → switch on “Price includes GST”. The guest pays exactly ₹100; the bill marks it with * and shows the GST inside it.",
      "Settings → Bill design: upload your logo, pick a style, choose what to print, and press Save. Use “Test print” to check your printer.",
      "Table setup: add your areas and tables (for example T1 to T12 in the Main hall).",
      "Menu → Import menu: upload your Excel / CSV sheet (or the export from your old billing software), take photos of your printed menu card, or paste lines. You check the list — and fix any price — before anything is added.",
      "Settings → Staff: give each cashier and captain their own sign-in. Add a “Kitchen screen only” account for a tablet in the kitchen.",
      "Settings → Owner alerts: your WhatsApp number, for alerts and the daily report.",
      "Optional: Settings → Loyalty (points for regulars), Settings → QR menu (print QR codes for tables), Settings → Online & delivery (your own ordering and booking links), Stock & recipes.",
    ],
  },
  {
    title: "2. Taking a dine-in order",
    points: [
      "On Tables, tap a free (white) table.",
      "Tap dishes to add them. Type a short code or name in the search box and press Enter to add quickly.",
      "Dishes with portions (Half / Full) or add-ons (spice level, extra cheese, “add a drink”) ask what the guest wants. Tap the speech bubble on an item to add a note like “less spicy”.",
      "Press “Send to kitchen”. A kitchen ticket (KOT) prints with only the new dishes — one ticket for each kitchen station (for example Tandoor and Bar) — and it appears on the kitchen screen. The table turns yellow.",
      "When the guests order more, open the table again, add dishes and send to the kitchen again. Only the new dishes print.",
    ],
  },
  {
    title: "3. Bill and payment",
    points: [
      "Open the table and press “Print bill”. The bill gets its number and the table turns green.",
      "Add a discount by tapping “+ Add discount” above the total: pick one of your offers, type a coupon code like WELCOME50, or give a percent or amount with a reason. Cashiers can only give as much as their rights allow.",
      "Tap the service charge on the bill to change or remove it when a guest asks.",
      "Add the customer's phone number (tap “Add customer”): known guests fill in by themselves and you see their visits and loyalty points. Tap “Use loyalty points” to take points off the bill.",
      "Press “Take payment”: choose Cash, UPI or Card, or “Split payment” for part cash, part UPI. For cash, type what the guest gave you to see the change. “Pay later” puts the bill on the customer's account.",
      "After payment the table is free again. Press “WhatsApp bill” to send the guest their bill as a link — no paper needed. The link also asks the guest to rate their visit.",
      "More actions (⋯) → “Complimentary (on the house)” for the owner's guests or a food complaint, and “Change payment mode” when a paid bill was marked cash instead of UPI. Both are kept in the activity history.",
      "Wrong bill made by mistake? Owner / manager only: open the paid bill (Bills → the bill) → ⋯ → “Edit this paid bill”, even after the day is closed. Change a quantity or price, take a dish off, add a dish that was missed, or change the discount, and write the reason. The bill keeps its number, the difference goes on the payment (cash first) and stock follows the dishes. Every change — who, when, what and why — is in Activity and in Reports → Bill edits (with a CSV download), and the bill shows “Edited” in Bills. A closed day's cash count stays as it was counted.",
      "Money back on a paid bill (cold food, a returned dish, a goodwill amount): owner / manager → ⋯ → “Credit note / give money back”. Choose some dishes, the whole bill or an amount, how the money goes back and why. The bill stays as it was issued; the credit note gets its own number (e.g. SGCN1) and prints. Cash given back comes off the day's expected cash; GSTR-1 takes it off B2CS (or lists it in CDNR for business customers) and Tally gets a Credit Note voucher. Reports → Credit notes lists them.",
      "GST e-invoicing (only above the ₹5 crore turnover limit): switch it on in Settings → Integrations → GST e-invoicing, and fill in the restaurant's GSTIN, address and PIN code. For a paid bill to a customer with a GSTIN: ⋯ → “E-invoice (IRN)”, check the customer's legal name, address, city and PIN, then either “Register IRN” (with your own e-invoice API registration) or “Download JSON”, upload it on einvoice1.gst.gov.in and load the file the portal gives back (Reports → GST e-invoices does a whole month at once). The IRN and the signed QR code then print on the bill; credit notes to businesses get their own IRN too.",
      "Backup: Settings → Restaurant → “Download all data (ZIP)” gives every bill, customer, dish, stock entry, expense, salary and more as CSV files (open in Excel) plus one complete JSON copy. Passwords and API keys are left out. Keep one safe every month.",
    ],
  },
  {
    title: "4. Takeaway, delivery, Zomato and Swiggy",
    points: [
      "Press “Takeaway” at the top (or “New delivery” on Tables).",
      "Tap “Add customer” to choose where the order came from: walk-in, phone, Zomato, Swiggy or another app, and type the app's order ID. It prints on the kitchen ticket and the bill.",
      "Packing and delivery charges are added by themselves (set them in Settings → Tax & charges). Tap them on the order to change or remove them.",
      "Orders from Zomato or Swiggy open the payment as “Paid online / app”, so your cash stays correct. With a special price list for the apps, their dishes take the app price by themselves.",
      "Delivery: open the delivery order (from the card on Tables). In the blue bar at the top, choose the rider — or “+ New rider…” to add one — then press “Out for delivery” and later “Delivered”. Choosing a rider is optional. “Tell the customer” sends them a WhatsApp that the order is on the way.",
      "Takeaway: each order gets a token number on the kitchen ticket and bill. Open Settings → Kitchen → Token screen on a TV so guests see when their order is ready, and press “Handed over” when they collect it.",
      "Running takeaway and delivery orders, and new orders from your online ordering link, show at the top of Tables.",
    ],
  },
  {
    title: "5. Split the bill, move or merge tables",
    points: [
      "Open the order, tap ⋯ → “Split bill / move items to another table”.",
      "Choose the dishes (and how many of each), then where they go: a separate bill at the same table, a free table, or a running table (merge).",
      "To merge two tables, choose “Select all” and pick the other table. The empty table becomes free.",
      "Separate bills show at the top of Tables and as “+1 bill” on the table.",
    ],
  },
  {
    title: "6. Kitchen screen",
    points: [
      "Open “Kitchen screen” on a tablet or TV in the kitchen (or sign in there with a “Kitchen screen only” account).",
      "New tickets appear by themselves with a sound, oldest first. They turn amber after 10 minutes and red after 20.",
      "Tap a dish when it is ready, or “All ready” for the whole ticket. The table shows “2 ready” on Tables and the waiter taps “Served”.",
      "With kitchen stations (Settings → Kitchen), each station's screen can show only its own dishes: choose the station at the top of the kitchen screen.",
      "“Sold out dishes” lets the kitchen switch off a dish; the tills stop selling it at once.",
    ],
  },
  {
    title: "7. QR menu and table ordering",
    who: "Owner / manager",
    points: [
      "Settings → QR menu → “Print QR codes”: one code for each table, plus one for the menu only.",
      "Guests scan with their phone camera to see your menu, call a waiter or ask for the bill. With table ordering switched on, they can also order.",
      "Guest orders show on Tables in purple. Open the table, check the dishes marked “ordered by guest” and press “Send to kitchen”. Nothing reaches the kitchen without staff.",
      "A waiter call shows in red on Tables. Press “Done” when someone has gone to the table.",
      "Guests can also see their running bill on the QR page and pay it by UPI; the table shows “paid by UPI” for staff to check and close.",
      "Add dish photos from Menu (open a dish → “Add a photo”) so the QR menu looks like an app. Untick “Show on the QR menu” for dishes only staff should sell.",
    ],
  },
  {
    title: "8. Menu extras: add-ons, special prices and offers",
    who: "Owner / manager",
    points: [
      "Menu → Add-ons & combos: make a group such as “Spice level” (guest must pick 1), “Toppings” (pick any) or “Add a drink” with prices, then tick the dishes it goes with.",
      "Menu → Special prices: make a price list for Zomato & Swiggy (+15%), an area such as the rooftop, or happy hours (drinks 20% off on weekdays 4 to 7 pm). Set a percent for the whole list or type a price for single dishes.",
      "Menu → Offers & coupons: “10% off above ₹1000 (up to ₹200)”, a coupon code such as WELCOME50, or a weekday lunch offer. Cashiers pick them when adding a discount; the bill only takes them when the rules match.",
      "Category settings: choose which kitchen station cooks each category (Tandoor, Bar…). Add stations in Settings → Kitchen.",
    ],
  },
  {
    title: "9. Your own online ordering, kiosk and table bookings",
    who: "Owner / manager",
    points: [
      "Settings → Online & delivery: switch on online ordering (takeaway, and delivery if you deliver), set a minimum order, and copy your link for Instagram, Google Maps and WhatsApp. No commission.",
      "Guests pick a pickup or delivery time and get a link to follow their order. New orders show in purple on Tables; check them and press “Send to kitchen” to accept, then send the guest the tracking link on WhatsApp.",
      "Kiosk link: open it on a tablet at the counter so walk-in guests order by themselves and pay at the counter.",
      "Reservations: add bookings from phone calls with the time, guests, table and occasion. Switch on the booking link so guests can ask for a table; requests show on Tables for you to confirm on WhatsApp. Press “Seat now” when they arrive to open their order at a table.",
    ],
  },
  {
    title: "10. Customers, loyalty, dues and feedback",
    who: "Owner / manager",
    points: [
      "Every paid bill with a phone number saves the customer. Customers shows visits, total spent, last visit, points and what they owe.",
      "Settings → Loyalty: choose how many points a bill earns (for example 5% of the bill) and when they can be used. 1 point = ₹1 off.",
      "Open a customer to add notes or a birthday, give or take away points with a reason, or message them on WhatsApp. Download the list as CSV.",
      "Account: set a credit limit for regulars who pay later, record money they pay you (dues or an advance for their wallet) and send a WhatsApp reminder of what they owe. Money received shows in the day close.",
      "Feedback & ratings: guests rate food, service and ambience from the bill link. 4 and 5 stars are asked to review you on Google (add your Google review link); 1 and 2 stars appear here to call back.",
      "WhatsApp offers: send a message to birthdays this week, guests not seen for a month, regulars or everyone. Each message carries the guest's name; WhatsApp opens ready and you press send.",
    ],
  },
  {
    title: "11. Cash, expenses and closing the day",
    points: [
      "Cash & expenses → “Add expense” for money paid out (vegetables, gas, staff advance). Cashiers can add today's expenses.",
      "At night the owner opens “Day close”: it shows sales by payment mode, expenses and the cash that should be in the drawer.",
      "Count the drawer (“Count notes” adds up the notes for you), type what you leave for tomorrow and press “Close the day”. Short or extra cash is shown in red or amber.",
      "“Print day summary” prints the day on the thermal printer, and “Send on WhatsApp” sends the owner the day's numbers. “Past days” lists every closed day.",
    ],
  },
  {
    title: "12. Stock, suppliers and dish costing",
    who: "Owner / manager",
    points: [
      "Stock & recipes → add what you buy (paneer, oil, chicken…) with its unit, or paste many at once.",
      "Recipes: tap a dish and add what one plate uses (for example 0.18 kg paneer). Every paid bill then takes it out of stock by itself.",
      "Record purchases (tick “Paid in cash from the till” to also save it as an expense), wastage and stock counts.",
      "Items at or below their warning level show as “Low”, and Tables shows a reminder. The usage report shows opening, bought, used, wasted and closing stock.",
      "Purchase orders: list what you need from a supplier and send it on WhatsApp. When the goods come, press “Received”: stock goes up and the bill is added to what you owe the supplier.",
      "Suppliers: see what you owe each one and record payments (saved as a “Supplier payment” expense).",
      "Dish costing: what each plate costs you from its recipe, and your profit on it.",
    ],
  },
  {
    title: "13. Mistakes and changes",
    points: [
      "Remove a dish not yet sent to the kitchen with the minus button.",
      "Removing a dish the kitchen already has asks for a reason; it is kept in the activity history.",
      "Move a running order to another table with ⋯ → “Move to another table”.",
      "Cancel an order with ⋯ → “Cancel order”. Once food went to the kitchen, only the owner / manager can cancel. Cancelling a paid bill also gives back loyalty points and stock.",
      "Reprint any bill from Bills.",
    ],
  },
  {
    title: "14. Staff rights and shifts",
    who: "Owner / manager",
    points: [
      "Settings → Staff → Rights: choose for each cashier or captain the biggest discount they may give, and whether they may remove dishes, cancel orders, reprint bills, make bills complimentary, let customers pay later, change payment modes, see sales and add expenses.",
      "Staff press “Start my shift” in the menu when they arrive and “End” when they leave. Settings → Staff → Attendance shows the days and hours for the month.",
    ],
  },
  {
    title: "15. Reports",
    who: "Owner / manager",
    points: [
      "Reports shows sales, bills, average bill, payment modes, order sources, best-selling dishes, busy hours, sales by weekday, tax summary, expenses and cancellations.",
      "It also shows discounts by staff and offer, complimentary bills, removed dishes, riders' deliveries, ratings, customer dues, and for Zomato / Swiggy what you get after their commission (set it in Settings → Online & delivery).",
      "Download CSV files for Excel or your accountant.",
      "Settings → Activity history shows who discounted, removed items, cancelled or changed points.",
      "Owners with more than one outlet switch outlets at the top of the menu, and Reports shows all outlets side by side.",
    ],
  },
  {
    title: "16. Owner alerts and the daily report",
    who: "Owner / manager",
    points: [
      "Settings → Owner alerts: add your WhatsApp number (and email) and choose what to hear about. Alerts are always kept under Alerts in the menu, with a red count.",
      "You are alerted when: a bill is paid for less than it was printed for; a dish is removed or an order cancelled after the kitchen got it; a paid bill is cancelled; a discount is above your limit (15% by default) or a bill is complimentary; the payment mode of a paid bill is changed (cash → UPI); the cash is short at day close.",
      "Each alert says who did it — so give every cashier and captain their own sign-in. By default actions by owner / manager sign-ins are not alerted (switch on “Also alert for owner / manager accounts” if you want them).",
      "The daily report (sales, top dishes, cash vs UPI, discounts, cancellations, the cash count, stock running low) is sent when the day is closed, or at 7 am next morning if nobody closed it. Alerts → “Send on WhatsApp” sends today's report from your phone at any time.",
    ],
  },
  {
    title: "17. UPI that confirms itself (Razorpay)",
    who: "Owner / manager",
    points: [
      "Settings → UPI & Zomato / Swiggy: add your Razorpay Key ID and Key Secret (Razorpay must switch on “QR Codes” for your account). Add the webhook address shown there in Razorpay with the event qr_code.credited.",
      "Take payment → UPI → “Show QR”: the guest scans a QR for the exact bill. When they pay, the bill closes by itself — no screenshot to check.",
      "Bills sent on WhatsApp show a “Pay by UPI” button that works the same way.",
      "If the bill changes after the QR is shown, the screen says so; take the payment as UPI by hand.",
    ],
  },
  {
    title: "18. Zomato and Swiggy orders (UrbanPiper)",
    who: "Owner / manager",
    points: [
      "Zomato and Swiggy connect billing software through UrbanPiper. Sign up with UrbanPiper, switch on “Receive Zomato / Swiggy orders” in Settings → UPI & Zomato / Swiggy, and give UrbanPiper the order address shown there, plus your UrbanPiper API username and key.",
      "New app orders appear at the top of Tables with a sound. Open one and press “Accept & send to kitchen” (or Reject). Then “Food ready” and “Handed to rider” — each step is sent back to Zomato / Swiggy.",
      "“Accept orders automatically” sends every app order straight to the kitchen. “Try a test order” makes a pretend Zomato order so staff can practise.",
      "App orders carry no GST on your bill: Zomato / Swiggy pay GST on them (section 9(5)). If an app cancels an order, it is cancelled here too.",
    ],
  },
  {
    title: "19. When the internet goes down",
    points: [
      "Open the app once on each billing computer while the internet works: the menu and the offline billing screen are saved on that computer.",
      "When the internet drops on the Tables or order screen, a red bar counts down 8 seconds and the app moves to offline billing by itself — the new order you were typing comes along. Press “Stay here” to stop it, or “Switch now” to go at once. On other pages the red bar just offers “Open offline billing”.",
      "This works even when the Wi-Fi router still has power but its internet line is down (common in a power cut): the app checks the server every 20 seconds, not just the Wi-Fi.",
      "Kitchen during an outage: switch on Settings → Kitchen → “Keep the kitchen working when the internet is down”, then open the kitchen screens and printer stations once while the internet works. Counters link straight to them over your Wi-Fi: in offline billing, “Print KOT” appears on the kitchen screen under “Offline orders” and prints at the kitchen printer station. It needs the Wi-Fi router on power (UPS) — in a full power cut, the KOT prints on the counter printer as before.",
      "In offline billing, tap dishes, then “Print KOT” and “Paid by Cash / UPI / Card”: the bill prints and is saved on the computer. A table's order that was already sent to the kitchen stays on the server — bill it when the internet is back.",
      "Offline bills get their own numbers (for example OFFKQ-12) so they never clash with normal bills or another counter. Special prices and offers are not used offline.",
      "When the internet is back, the bills go to your account by themselves, with the day and time they were paid — they show in Bills, Reports, stock and the day close. The app then goes back to normal billing by itself (it waits if you are in the middle of a bill). Don't clear the browser's data while bills are waiting to sync.",
    ],
  },
  {
    title: "20. GST return (GSTR-1) and Tally",
    who: "Owner / manager",
    points: [
      "Reports → choose last month → “GST return & Tally”.",
      "GSTR-1: download B2CS, B2B, HSN / SAC and Documents tables as CSV files in the GST offline tool's layout. A bill becomes B2B when you add the guest's GSTIN (order screen → customer → Business GSTIN); the GSTIN prints on the bill.",
      "Bars: liquor is outside GST. In Menu, open the drink and switch on “Liquor — charge VAT instead of GST”, then enter your state's VAT rate. The bill shows a separate “VAT @x%” line; GSTR-1 leaves liquor out of B2CS / HSN and lists it under “Non-GST: liquor (8)”, and Tally gets “Liquor Sales (VAT)” and “Output VAT” ledgers.",
      "Tally: import the Ledgers file once (Gateway → Import → Masters), then the Sales vouchers file each month (Import → Transactions). Choose one entry per day or one per bill.",
    ],
  },
  {
    title: "21. Banquets and functions",
    points: [
      "Banquets (in the menu): owners, and staff given “Handle banquet bookings” in Settings → Staff.",
      "First time: Banquets → Halls & packages. Add each hall (guests it holds, usual rent) and your per-plate packages with their menus (one line per course).",
      "New booking: customer, occasion, date and time, hall, expected guests, guaranteed plates (always charged), package (fills the price and menu — change any line), hall rent, extras (decoration, DJ, cake), discount. GST is 5% on food and 18% on hall rent and extras by default; change it per booking if needed.",
      "It starts as an Enquiry. “Hold the hall (tentative)” keeps the slot for the customer; “Confirm booking” once they agree. The app refuses to confirm a hall that is already held at the same time, and warns you on the booking.",
      "Take payment: advance, part or final payment by cash, UPI, card, bank or cheque (tick “refund” to return money). Cash counts in that day's cash drawer and day close.",
      "Print the quotation / booking slip for the customer, the function sheet (menu, guests, notes, no prices) for the kitchen and staff, or send the details on WhatsApp.",
      "After the function: “Function done — make invoice”, enter the guests on the day. The tax invoice gets its own number (BQ-1, BQ-2…), shows CGST / SGST, payments and the balance, and goes into GSTR-1 and Tally. The booking is then locked.",
      "Calendar shows every function by day and hall. The daily report lists today's and the next two days' functions and the banquet money received.",
    ],
  },
  {
    title: "22. Staff salary",
    who: "Owner / manager",
    points: [
      "Staff salary (in the menu) → Add employee: name, work, monthly salary or daily wage, paid days off a month. Cooks and helpers don't need a sign-in; for those who have one, link it and their shifts fill in the days worked.",
      "Give advance: money before payday, from the till or by UPI. It is saved as today's expense and taken back from the next salary by itself.",
      "Each month: Salary sheet → Pay salary. Check the days worked, add a bonus or deductions, and pay. Monthly salary is paid per day: salary ÷ days in the month × (days worked + paid days off), never more than the full salary.",
      "The salary is saved as an expense (cash ones come out of the drawer at day close). Print the payslip to give the employee. Paid by mistake? Undo it: the expense goes and the advance is owed again.",
    ],
  },
  {
    title: "23. Gift cards",
    points: [
      "Gift cards (in the menu) → Sell gift card: value, how the buyer paid, who it is for, a message and an expiry date. Print the card or send it on WhatsApp.",
      "The money counts in that day's cash drawer, but not as sales: it becomes a sale when the card pays a bill.",
      "At billing: Take payment → Paid by → Gift card, and type the card number (GC-XXXX-XXXX). The balance shows as you type. Use Split payment when the card doesn't cover the whole bill.",
      "Cancelling a paid bill, or changing how it was paid, puts the money back on the card. Owners can cancel a lost card and record any money given back.",
    ],
  },
  {
    title: "24. Walk-in waitlist",
    points: [
      "Reservations → Walk-in waitlist → Add to waitlist: name, phone, guests and the wait you told them.",
      "The list shows how long each party has waited (red when longer than you told them) and which free tables fit them.",
      "Table ready sends them a WhatsApp message; Seat picks a free table and opens their order with their name and phone. The average wait today helps you quote the next party.",
    ],
  },
  {
    title: "25. Supplier bills, reordering and outlet transfers",
    who: "Owner / manager",
    points: [
      "Stock → Purchase orders → Scan supplier bill: take a photo of the bill. The items, quantities and rates are read for you and matched to your stock items (new ones can be added). Check them, enter any money paid, and Add to stock.",
      "New purchase order fills in what is running low with enough for about a week at your recent use, and picks the supplier you last bought from.",
      "Several outlets or a central kitchen: Stock → Outlet transfers → Send stock. It leaves your stock now and is added to the other outlet's stock when they press Received. A transfer not received yet can be cancelled.",
    ],
  },
  {
    title: "26. Customer screen at the counter",
    points: [
      "Put a second monitor or a tablet facing the guest and open /customer-display on it (signed in).",
      "On the billing computer: open any order → More (⋯) → tick “Show orders on the customer screen (this device)”.",
      "Guests see each dish as you add it and the total; once the bill is printed, a UPI QR for the exact amount. After payment it says Thank you.",
    ],
  },
  {
    title: "27. Profit & loss and menu engineering",
    who: "Owner / manager",
    points: [
      "Reports → choose the dates → Profit & loss: income before tax (restaurant and banquets), food bought, staff salary and every other expense, and what is left.",
      "It also shows what the dishes you sold should have used by their recipes. If you bought much more than that, check wastage, missing recipes or stock going missing.",
      "Menu engineering sorts dishes by how much they sell and earn per plate: Stars (keep), Workhorses (raise the price a little or cook cheaper), Hidden gems (push them), Rethink (change or drop). Dishes need a recipe to be sorted.",
    ],
  },
];

export default async function HelpPage() {
  // The address of this site, for the direct-printing shortcut.
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "restaurant-software-lyart.vercel.app";
  const appUrl = `${host.startsWith("localhost") ? "http" : "https"}://${host}/`;
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Help & guide" description="Everything you need, in plain words." />
      {STEPS.map((s) => (
        <Card key={s.title}>
          <CardHeader title={s.title} description={s.who} />
          <CardContent>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
              {s.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
      <Card>
        <CardHeader title="Printing tips" />
        <CardContent className="space-y-2 text-sm text-slate-700">
          <p>Bills and kitchen tickets open in a small window and the print dialog appears by itself. Choose your thermal printer and set margins to “None”.</p>
          <p>
            <b>Kitchen printer station:</b> so that orders from captains&apos; phones and every till print in the kitchen by themselves, choose “At the kitchen printer station”
            in Settings → Kitchen. On the computer next to the kitchen printer, sign in, open <b>/print-station</b>, tick what it prints (main kitchen, a station such as
            Tandoor, or bills sent from phones) and leave it open — with kiosk printing below, tickets print without any window. One computer per printer. If no station is
            open, the device that sends the order prints the ticket, so nothing is lost. A captain&apos;s phone can send bills to the counter printer too: ⋯ → “Send bills to
            the counter printer station”.
          </p>
          <div id="print-without-dialog" className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
            <p className="font-semibold text-slate-900">Print straight to the printer, without the print window (Windows)</p>
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Windows Settings → Bluetooth &amp; devices → Printers &amp; scanners: turn off “Let Windows manage my default printer”, click your thermal printer → “Set as default”. In its Printing preferences, choose the paper (for example 80 × 297 mm).</li>
              <li>Right-click the desktop → New → Shortcut. Paste this as the location (one line):
                <code className="mt-1 block break-all rounded bg-white px-2 py-1 text-xs ring-1 ring-slate-200">&quot;C:\Program Files\Google\Chrome\Application\chrome.exe&quot; --kiosk-printing --user-data-dir=&quot;C:\Billspoon&quot; --app={appUrl}</code>
                Name it “Billspoon” and finish.
              </li>
              <li>Always open Billspoon from this shortcut (sign in once). “Print bill”, kitchen tickets and the Print button now go straight to the default printer, and the bill window closes by itself.</li>
            </ol>
            <p className="text-slate-500">The print window still appears if Billspoon is opened any other way. For Microsoft Edge use <code className="rounded bg-white px-1">&quot;C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe&quot;</code> in the same line instead.</p>
          </div>
          <p>If your kitchen has no printer, open ⋯ on the order screen and switch off “Print kitchen ticket when sending” on that device, and use the kitchen screen instead.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Install it like an app" />
        <CardContent className="space-y-2 text-sm text-slate-700">
          <p>On a computer (Chrome or Edge): click the install icon at the right of the address bar. It opens in its own window, without browser tabs.</p>
          <p>On Android: open the menu (⋮) → “Add to home screen” / “Install app”. On iPhone or iPad: tap Share → “Add to Home Screen”.</p>
        </CardContent>
      </Card>
    </div>
  );
}
