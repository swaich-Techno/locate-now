import { dbConnect } from "@/lib/db";
import { seedBillingDefaults } from "@/lib/billing/seed";

async function main() {
  await dbConnect();
  const includeSamples =
    process.argv.includes("--samples") && process.env.NODE_ENV !== "production";
  const result = await seedBillingDefaults({ includeSamples });
  console.log(
    `Locate Now billing catalog ready: ${result.plans} plans, ${result.prices} regional prices, ${result.coupons} coupons, ${result.addOnPacks} add-on packs.`,
  );
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Billing seed failed.",
  );
  process.exitCode = 1;
});
