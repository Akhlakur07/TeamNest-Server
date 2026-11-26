/**
 * rollback-demo.js
 *
 * Demonstrates that MongoDB multi-document transactions roll back atomically.
 *
 * Scenario:
 *   1. Start a transaction and insert a WebhookLog + an Organization update.
 *   2. Intentionally throw an error mid-transaction (simulating a bug or DB error).
 *   3. abortTransaction() is called in the catch block.
 *   4. Prove that NEITHER the WebhookLog NOR the Organization update was persisted.
 *
 * Run with: node test/rollback-demo.js
 * (backend server does NOT need to be running — this hits MongoDB directly)
 */

const mongoose = require('mongoose');
const env = require('../config/env');
const { WebhookLog, Organization, Plan } = require('../models');

const FAKE_EVENT_ID = `evt_rollback_demo_${Date.now()}`;

function pass(label) { console.log(`  ✅ PASS  ${label}`); }
function fail(label, extra) { console.log(`  ❌ FAIL  ${label}  ${extra || ''}`); }

(async () => {
  await mongoose.connect(env.MONGO_URI, { dbName: env.DB_NAME });
  console.log('\n=== Transaction Rollback Demo ===\n');

  // ── Step 1: Find or create a dummy org to mutate inside the transaction ──
  let plan = await Plan.findOne({ slug: 'pro' });
  if (!plan) throw new Error('Run seed first: node seed/seed.js');

  let org = await Organization.findOneAndUpdate(
    { name: '__rollback_demo_org__' },
    {
      $setOnInsert: {
        name: '__rollback_demo_org__',
        status: 'PENDING',
        planId: plan._id,
        adminEmail: 'rollback@demo.com',
      },
    },
    { upsert: true, new: true }
  );
  const originalStatus = org.status;
  console.log(`Demo org status before transaction: "${originalStatus}"`);

  // ── Step 2: Run a transaction that WILL fail mid-way ──
  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    // Write 1: Insert a WebhookLog
    await WebhookLog.create(
      [{ stripeEventId: FAKE_EVENT_ID, type: 'invoice.paid', orgId: org._id }],
      { session }
    );
    console.log('  → WebhookLog inserted inside transaction');

    // Write 2: Update the org status
    await Organization.updateOne(
      { _id: org._id },
      { $set: { status: 'ACTIVE' } },
      { session }
    );
    console.log('  → Org status set to ACTIVE inside transaction');

    // Write 3: 💥 Intentional failure (simulates a bug / downstream error)
    console.log('  → 💥 Simulating failure mid-transaction...');
    throw new Error('Simulated failure: payment gateway timeout');

    await session.commitTransaction(); // never reached
  } catch (err) {
    console.log(`  → Caught error: "${err.message}"`);
    await session.abortTransaction();
    console.log('  → abortTransaction() called — all writes rolled back\n');
  } finally {
    await session.endSession();
  }

  // ── Step 3: Verify nothing was persisted ──
  console.log('=== Verifying rollback ===\n');

  const logExists = await WebhookLog.exists({ stripeEventId: FAKE_EVENT_ID });
  if (!logExists) {
    pass('WebhookLog was NOT persisted (rolled back)');
  } else {
    fail('WebhookLog was persisted — rollback did NOT work!');
  }

  const orgReloaded = await Organization.findById(org._id);
  if (orgReloaded.status === originalStatus) {
    pass(`Org status is still "${originalStatus}" (rolled back, not "ACTIVE")`);
  } else {
    fail(`Org status changed to "${orgReloaded.status}" — rollback did NOT work!`);
  }

  // ── Step 4: Now run the SAME transaction successfully ──
  console.log('\n=== Running the same transaction successfully ===\n');

  const session2 = await mongoose.startSession();
  try {
    session2.startTransaction();

    await WebhookLog.create(
      [{ stripeEventId: FAKE_EVENT_ID, type: 'invoice.paid', orgId: org._id }],
      { session: session2 }
    );
    await Organization.updateOne(
      { _id: org._id },
      { $set: { status: 'ACTIVE' } },
      { session: session2 }
    );

    await session2.commitTransaction();
    console.log('  → commitTransaction() called\n');
  } catch (err) {
    await session2.abortTransaction();
    throw err;
  } finally {
    await session2.endSession();
  }

  const logAfterCommit = await WebhookLog.exists({ stripeEventId: FAKE_EVENT_ID });
  const orgAfterCommit = await Organization.findById(org._id);

  if (logAfterCommit) {
    pass('WebhookLog IS persisted after commit');
  } else {
    fail('WebhookLog missing after commit');
  }
  if (orgAfterCommit.status === 'ACTIVE') {
    pass('Org status is "ACTIVE" after commit');
  } else {
    fail(`Org status is "${orgAfterCommit.status}" — expected ACTIVE`);
  }

  // ── Cleanup ──
  await Organization.deleteOne({ _id: org._id });
  await WebhookLog.deleteOne({ stripeEventId: FAKE_EVENT_ID });

  console.log('\n✅ Demo complete — cleanup done.\n');
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error('CRASH:', err);
  await mongoose.disconnect();
  process.exit(1);
});
