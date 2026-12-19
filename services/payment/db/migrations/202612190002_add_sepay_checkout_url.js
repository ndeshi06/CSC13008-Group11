
export async function up(db) {
  await db.schema.alterTable("payment_sessions", (table) => {
    table.text("sepay_checkout_url").nullable();
  });
}

export async function down(db) {
  await db.schema.alterTable("payment_sessions", (table) => {
    table.dropColumn("sepay_checkout_url");
  });
}
