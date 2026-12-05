import JournalVoucher from "../models/JournalVoucher.js";

export async function ensureVoucherIndexes() {
  await Promise.all([
    JournalVoucher.collection.createIndex(
      { shop: 1, reference: 1 },
      { unique: true, name: "shop_1_reference_1" },
    ),
    JournalVoucher.collection.createIndex(
      { shop: 1, voucherDate: -1 },
      { name: "shop_1_voucherDate_-1" },
    ),
  ]);
}
