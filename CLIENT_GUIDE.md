# Central Showroom ERP — Simple User Guide (Nepal Supply Chain, Dispatch & POS)

Welcome to your **Central Showroom ERP** guide.  
This handbook explains, in simple everyday English, how your whole business runs from **Central Showroom HQ (`SRA-HQ-001`)** out to regional warehouses, partner shopkeepers, and sub-dealers across all **7 Provinces of Nepal** — with real practical examples.

---

## 1. What This System Does (In Simple Words)

Think of the system as **one shared control room** linking:

1. **Central Showroom HQ (`SRA-HQ-001`)** — There is only **1 Central Showroom** and **1 Super Admin** in the whole system. HQ adds products, creates barcodes, prints sticker labels, sends stock out on trucks, checks payments, and watches live reports across Nepal.
2. **Regional Warehouses & Partner Shopkeepers** — Shops across Koshi (`KOS`), Madhesh (`MAD`), Bagmati (`BAG`), Gandaki (`GAN`), Lumbini (`LUM`), Karnali (`KAR`), and Sudurpashchim (`SUD`). They receive stock from HQ, scan items to sell to customers (or allocate to Sub-Dealers), and pay HQ.
3. **Sub-Dealers** — Smaller dealers working under a Shopkeeper or directly receiving stock and selling at retail/wholesale counters.

Every barcode sticker created in this system has a **tamper-proof security code (HMAC)** inside it, so fake or duplicate stickers are caught immediately, and every stock movement and rupee is recorded automatically in **Bikram Sambat (BS)** dates and **Nepali Rupees (`Rs.`)**.

---

## 2. Staff Accounts & Roles (Who Can Do What)

> **Important:** Nobody from the public can sign up on the login page (`/login`). Only your HQ Admin or a Shopkeeper creates staff accounts in **Staff & RBAC (`/users`)**.

| Role | Who Is This Person? | What They Mainly Use |
| :--- | :--- | :--- |
| **Super Admin** | The single owner / head of Central Showroom HQ | Full control over everything: organizations, users, catalog, barcodes, dispatches, POS, returns, and Khata accounts. |
| **Showroom Admin** | Senior HQ manager / accounts head | Almost full HQ access: managing shops, products, barcodes, verifying bank/cash payments, and viewing reports. |
| **Dispatch Officer** | Showroom warehouse / loading staff | Creating & printing barcode stickers, packing Master Cartons, sending shipments, printing Challans, and handling returns. |
| **Province Manager** | Area manager watching one or more provinces | Viewing shops, stock, dispatches, and settlements in their province(s). |
| **Shopkeeper** | Partner shop owner outside HQ | Receiving trucks, creating their own Sub-Dealers, selling on **POS & Scanner (`/pos`)**, checking their Khata balance, and recording payments to HQ. |
| **Sub-Dealer** | Local dealer under a Shopkeeper | Selling at the **POS & Scanner (`/pos`)** counter (works online & offline) and checking their stock/Khata balance. |

### What is the "Offline POS PIN"?
When creating a Shopkeeper or Sub-Dealer user in **Staff & RBAC (`/users`)**, you can set a **4–6 digit Offline POS PIN**. At a shop counter with unstable internet, the cashier can click **PIN Lock** on `/pos` when stepping away from the screen and unlock the counter anytime using that 4–6 digit PIN — even without internet!

---

## 3. Practical Step-by-Step Guide (Day-to-Day Work)

---

### Step 1: Set Up Shops & Staff (`/organizations` & `/users`)

**Example:** You sign up a new shopkeeper called *Pokhara Electronics* in Gandaki Province (`GAN`).

1. Open **Provinces & Shops (`/organizations`)** from the left menu and click **Add Organization**.
2. Pick:
   - **Type:** `Shopkeeper` (or `Regional Warehouse`, or `Sub-Dealer` attached to a Shopkeeper).
   - **Province & Location:** e.g. *Gandaki Province* -> *Pokhara Metropolitan*.
   - **PAN/VAT Number, Phone & Contact Person.**
   - **Settlement Model (How this shop pays HQ):**
     - **Consignment (Pay on Sale):** Best when you trust a dealer with showroom stock. Stock value stays *Unsold Exposure* until they scan and sell items at `/pos` — only sold items become due!
     - **Credit Wholesale (Invoice):** The full invoice becomes due right when stock is dispatched/received.
     - **Hybrid Settlement:** Combines consignment/credit tracking based on your agreement.
   - **Credit Limit (NPR):** e.g. `500000` (Rs. 5,00,000). The Dispatch screen will warn you if a new truck puts this shop over its limit.
   - **Default Price Tier:** `Wholesale`, `Retail`, or `Sub-Dealer`.
3. Next, go to **Staff & RBAC (`/users`)**, click **Provision User**, select the new organization (*Pokhara Electronics*), assign role **Shopkeeper**, enter their work email/password, and set their 4–6 digit **Offline POS PIN**.

---

### Step 2: Add Products with Auto-SKU & 3 Prices (`/catalog`)

**Example:** You want to add *Sujata Mixer Grinder 900W* in category *Appliances*.

1. Open **Catalog & Pricing (`/catalog`)** and click **Add Product SKU**.
2. Type the **Product Name** and **Category** — notice **you do NOT need to invent SKU codes manually**. The system automatically generates a clean code (like `APPSUJ001`) without dashes so it fits neatly inside barcodes!
3. Choose **Tracking Mode**:
   - **SERIALIZED:** Best for higher-value items where every single box has its own unique serial sticker (`U0001`, `U0002`, ...) — e.g. Mixers, Solar Inverters, Heaters, Fans.
   - **BATCH_QUANTITY:** Best for bulk/fast-moving items sold by quantity from one shared lot sticker (`L0001`) — e.g. Cables, Bulbs, Switches, Accessories.
4. Set your **3 NPR Prices**:
   - **Retail Price** (walk-in end customer price)
   - **Wholesale Price** (price for Shopkeepers)
   - **Sub-Dealer Price** (price for Sub-Dealer allocations)
5. Save! You can see live HQ available stock, network shop stock, and in-transit stock right in the catalog table.

---

### Step 3: Create Many Barcodes at Once & Print Stickers (`/barcodes`)

Open **Barcode & QR Studio (`/barcodes`)**. You now have **3 clean tabs** at the top so everything stays organized:

1. **Tab 1 — Bulk Mint Generator (All Active Products Together):**
   - Set **Target Province Tag** (e.g. `BAG` for Central Showroom stock), **Shared Batch ID** (e.g. `B20831119`), and optional Manufacture/Expiry dates.
   - Use quick one-click buttons at the top:
     - **Select All** or **Clear**
     - **Preset: 10 Serial / 100 Lot** (quickly sets 10 units for every Serialized product and 100 units for every Batch product!)
     - **Preset: 25 Serial / 500 Lot**
     - **Toggle All Box QRs** (adds a **Master Carton QR** for every checked product so an entire box can be scanned in one beep later!)
   - Review the bottom summary (*Selected products, total units, Master Cartons*) and click **Mint Selected Product(s)**.
   - The system immediately posts `INITIAL_STOCK` for Central Showroom HQ and **opens Tab 2 with your brand-new labels ready to print!**

2. **Tab 2 — Thermal Label Sheet (Print Stickers):**
   - Pick your sticker paper layout:
     - **50×25mm Unit Thermal** (for individual product stickers)
     - **100×60mm Master Carton** (big box sticker with box barcode + signed QR)
     - **A4 3-Column Sheet** (for printing on regular office A4 sticker sheets)
   - Click **Print Labels**. Every label has both a **1D barcode** (for laser guns) and a **Signed QR code** (for phone cameras).

3. **Tab 3 — Barcode Registry (Browse Old Stickers):**
   - Filter any older barcode by SKU, type (`UNIT_SERIAL`, `BATCH_LOT`, `MASTER_CARTON`), or status (`IN_SHOWROOM`, `IN_TRANSIT`, `AT_SHOPKEEPER`, `SOLD`), check the ones you want to reprint, and click **View Selected in Label Sheet**.

---

### Step 4: Send Stock to Shops & Print the Truck Challan (`/dispatch`)

**Example:** You want to send 10 Mixers inside 1 Master Carton to *Pokhara Electronics*.

1. Open **Dispatch & Manifests (`/dispatch`)** on the **New Dispatch** tab.
2. Pick the **Destination Shopkeeper / Sub-Dealer**.
   - **Credit Limit Guardrail:** Right below the dropdown, a status box automatically shows their *Pending Due*, *Unsold Stock Exposure*, *Projected Total*, and a color bar! If the new shipment pushes them over their **Credit Limit**, a red warning banner alerts you before dispatching.
3. Scan items with a phone camera (**Camera Scan**), USB/Bluetooth laser gun, or simply filter by SKU/name in **Available in Central Showroom** and click items to stage them:
   - **Pro Tip:** Scanning **1 Master Carton QR** automatically stages the entire box at once!
4. Fill in Nepal logistics details: **Transporter / Cargo Name**, **Vehicle No.** (e.g. `Ba 2 Kha 4412`), **Driver Name & Phone**, and **Bilty / Waybill Number**.
5. Click **Confirm & Dispatch Shipment**.
6. Switch to **Manifests** and click **Challan** on any shipment to print an official **Dispatch Challan & Gate Pass (ढुवानी चलान)** with HQ PAN/VAT, Shopkeeper PAN/VAT, vehicle/bilty info, itemized quantities & prices, and 3 signature blocks (*Dispatched By, Driver, Received By*).

---

### Step 5: Receive the Truck at the Shop (`/dispatch` -> Manifests)

When the truck reaches Pokhara:
1. The Shopkeeper (or HQ staff) opens **Dispatch & Manifests (`/dispatch`)** -> **Manifests**.
2. Find the manifest (`IN_TRANSIT`) and click **Receive / Reconcile**.
3. For each item, confirm:
   - **Received Good Qty**
   - **Damaged Qty** (if broken during transport)
   - **Short / Missing Qty** (if lost on the way)
   - Add discrepancy notes if anything was damaged or short.
4. Submit! Stock immediately moves from *In Transit* to the Shopkeeper's *Available Stock*.

---

### Step 6: Sell at the Shop Counter — Online or Offline (`/pos`)

Open **POS & Scanner (`/pos`)**. This screen is built to keep working even if the shop's Wi-Fi drops completely:

1. **Compact Scanner + Local Stock List (Left):**
   - Point a USB laser scanner at the top barcode box, click **Camera Scan** on a phone/tablet, or simply tap any item in **Local Shop Stock** (stored right inside the browser's IndexedDB offline cache).
   - **Smart Auto-Receive:** Even if an item is still marked `IN_TRANSIT` (e.g. truck arrived and customer wants to buy immediately before manifest receiving was clicked), scanning it at POS marks it for auto-receive when synced!
2. **Choose Sale Tier & Buyer (Right):**
   - Switch instantly between **Retail**, **Wholesale**, or **Sub-Dealer Alloc** (prices update automatically using the 3-tier prices from `/catalog`!).
   - Enter Customer Name, Phone, and **Buyer PAN/VAT (Optional)**.
   - Adjust **Qty**, **Rate**, **Disc/Unit**, **Bill Discount**, **Paid at Counter**, and tick **Add 13% Nepal VAT** if issuing a VAT Tax Bill.
3. **Complete Sale:**
   - **When Online:** Records the sale and syncs immediately to the HQ ledger.
   - **When Offline:** Saves the sale safely to the **Offline Sync Queue** in the browser and syncs automatically as soon as internet comes back.
4. **Print 80mm Thermal Slip or Full A4 Nepal Tax Invoice:**
   - Right after checkout — or anytime from the **Recent Sales & Receipts** tab at the bottom — click **Receipt**.
   - Toggle between **80mm Thermal** (compact counter slip) and **A4 Tax Invoice** (`TAX INVOICE (कर विजक)` with Seller & Buyer PAN/VAT, Taxable Amount, 13% VAT, Balance/Credit Due, and signature lines), then click **Print**.
   - Click **Export Sales CSV** anytime to download your POS sales list into Excel.

---

### Step 7: Spot Fake Barcodes, Handle Returns & Export Stock Reports (`/inventory`)

Open **Inventory & RMA (`/inventory`)**:

1. **Forensic Inspector (Tab 1):**
   - Scan or paste any barcode string (`SRA-...`) to verify its cryptographic HMAC checksum (`AUTHENTIC CRYPTOGRAPHIC HMAC MATCH` vs warning).
   - See who currently holds that item (`Current Custodian`), which dispatch manifest carried it, and its entire timeline from minting -> dispatch -> sale/return.
2. **RMA & Quarantine (Tab 2):**
   - Process **Shopkeeper Return -> Central Showroom**, **Customer Return -> Shopkeeper**, or **In-Shop Damage Quarantine**.
   - Tick *Item is Defective / Damaged* if faulty. Submitting updates barcode status, logs inventory events, and automatically posts a `RETURN_CREDIT_NOTE` so the shop isn't billed for returned stock.
3. **Ledger & Snapshots (Tab 3):**
   - Filter stock by Organization, Event Type, or SKU/product.
   - Click **Export Stock Snapshots CSV**, **Export Ledger Events CSV**, or **Print Inventory Report** to share clean stock valuation audits.

---

### Step 8: Track Khata Balances, Verify Payments & Print Vouchers (`/settlements`)

Open **Financial Ledger (`/settlements`)**. This is your automated Khata & Accounts department:

1. **Shop Accounts (Tab 1):**
   - Shows every partner's **Total Dispatched**, **Realized Sold** (for consignment & sales), **Unsold Stock**, **Verified Paid (Cash / Bank)**, and **Pending Due**.
   - Click **Statement** on any shop to open their full **Dealer Khata Audit Statement**:
     - Filter by **From Date / To Date** or **Ledger Entry Type** on screen.
     - View both ledger debits/credits and the **Payment Collection History** sub-table.
     - Print the formal Khata Statement (with 3 signatory lines) or click **Export CSV**.
2. **Record & Verify Payments (Tab 2 — Collection Queue):**
   - Click **Record Payment Collection** to enter **Cash, Bank Transfer, Cheque, ConnectIPS, Fonepay, or eSewa/Khalti** payments with cheque/ref number and bank name.
   - **Two-Step Control:** When a shopkeeper submits a payment, it sits in `PENDING_VERIFICATION` until **Showroom Admin / Super Admin** clicks **Verify**, **Reject**, or **Bounced** (for cheques). HQ Admins can tick *Verify & Post Credit Immediately* when recording directly.
   - Click **Voucher** on any payment row to print an official **Payment Receipt Voucher (भुक्तानी रसिद)** showing Payer/Receiver PAN/VAT, Cheque/Bank details, amount, status, and signature blocks!
3. **Aging Receivables (Tab 3):**
   - Breaks unpaid dues into **0–15 Days**, **16–30 Days**, **31–60 Days**, and **60+ Days** overdue using FIFO matching against verified payments.
4. **Export CSV on Every Tab:** Use the **Export CSV** button in the filter bar to download Shop Accounts, Payment Collections, or Aging Receivables straight to Excel.

---

### Step 9: Watch All 7 Provinces Live (`/dashboard`)

Open **Command Center (`/dashboard`)**:
- **Live Telemetry Badge:** Automatically refreshes whenever a truck is dispatched, a shop receives stock, a POS counter makes a sale, or a payment is recorded anywhere in Nepal!
- **Quick Filters:** Filter by Province, District/Municipality, specific Shopkeeper, and Date Window (`Today`, `7D`, `30D`, `All`).
- **4 Live KPI Cards:** *Items In-Transit*, *Remaining Shop Stock* (plus Central Showroom HQ stock), *Items Sold Today*, and *Pending Receivables*.
- **7-Province Interactive Heatmap:** Click any province card (*Koshi* through *Sudurpashchim*) to zoom the entire dashboard onto that province!
- **Top-Performing Shopkeepers** table with one-click **Audit** links to open that shop's statement in `/settlements`.

---

## 4. Everyday Comfort & Speed Tips

- **More Room for Tables:** Click the collapse icon (`PanelLeftClose`) next to *Central Showroom ERP* in the dark left sidebar to shrink the menu down to slim icons! The system remembers your choice.
- **Light & Dark Mode:** Click the **Dark / Light** button in the top header anytime. Light mode uses crisp white cards over soft slate; Dark mode switches to deep high-contrast dark surfaces with bright emerald action buttons.
- **Fast Navigation:** Active menu highlights and the top emerald progress bar react immediately when you click any page, and repeated visits reuse cached session permissions so switching tabs feels snappy.
- **Quick Jumps:** Use the top-right header pills (**POS**, **Dispatch**, **Barcodes**) to jump straight into common tasks from anywhere.

---

## 5. Update History (Plain-English Changelog)

> *Every future feature or improvement added to the ERP will be summarized right here in plain English so your team always knows what changed and how to use it.*

### Latest Improvements (2026-11-19 / 2083 Mangsir)
1. **Built-In Client Guide Popup on Login & Help Page (`/guide`):**
   - As soon as a user signs in, the plain-English **Quick Client Guide** opens automatically right inside the website (with step-by-step buttons, real examples, staff role breakdown, and updates log).
   - You can dismiss it until the next update (**Got It — Hide Until Next Update**) or reopen it anytime from the green **Guide** button in the top header or **Client Guide & Help (`/guide`)** in the left menu.
2. **Snappier Page Switching:**
   - Removed slow duplicate database checks on every page switch and added a short 60-second server session cache, parallel data loading, instant menu highlights, and loading skeletons. Switching between pages now responds immediately.
3. **Cleaner, Comfortable UI/UX Across All Screens:**
   - Upgraded fonts to **Plus Jakarta Sans** + **JetBrains Mono** (clean aligned numbers in tables), removed muddy grey backgrounds in favor of crisp Light Mode + high-contrast Dark Mode, made the left sidebar collapsible, shrank the idle Barcode Scanner box until you click **Camera Scan**, and organized **Barcode Studio**, **POS Bottom Logs**, **Command Center Filters**, and **Dispatch Stock Search** cleanly.
4. **Printable POS Bills, Khata Statements, Payment Vouchers & Excel CSV Exports:**
   - Added **80mm Thermal Slip** & **A4 Tax Invoice (कर विजक)** switching on `/pos`, plus **Export Sales CSV** and full line-item receipt reprints for older synced bills.
   - Added date/type filters, Payment History table, signature blocks, printable **Payment Receipt Vouchers (भुक्तानी रसिद)**, and **Export CSV** on all 3 tabs of `/settlements`.
   - Added **Export Stock Snapshots CSV**, **Export Ledger Events CSV**, and **Print Inventory Report** on `/inventory`.
5. **Automatic SKUs & Multi-Product Bulk Barcode Minting:**
   - Removed manual SKU typing when adding products in `/catalog` (auto-generated safely without dashes).
   - Upgraded `/barcodes` so you can select all products at once, apply one-click quantity presets, include Master Carton QRs, and generate barcodes for your entire catalog in one batch.
