
export async function up(db) {
  await db.schema.alterTable("payment_sessions", (table) => {
    table.string("sepay_order_invoice_number", 64).nullable().unique();
    table.string("sepay_transaction_id", 128).nullable().unique();
  });
}

export async function down(db) {
  await db.schema.alterTable("payment_sessions", (table) => {
    table.dropUnique(
      ["sepay_order_invoice_number"],
      "payment_sessions_sepay_order_invoice_number_unique"
    );
    table.dropUnique(
      ["sepay_transaction_id"],
      "payment_sessions_sepay_transaction_id_unique"
    );
    table.dropColumn("sepay_order_invoice_number");
    table.dropColumn("sepay_transaction_id");
  });
}
