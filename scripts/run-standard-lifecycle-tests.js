// Runs the reusable internal-ID lifecycle/sync suite on the shared Firestore
// emulator harness, against the repository's real firestore.rules.
process.env.TEST_COMMAND = 'npx tsx --test src/app/features/standards/services/standard-internal-id-lifecycle.emulator.test.ts';
require('./run-firestore-rules-tests.js');
