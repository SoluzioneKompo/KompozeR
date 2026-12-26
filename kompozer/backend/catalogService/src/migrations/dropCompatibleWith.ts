/**
 * One-shot migration: removes the legacy `compatibleWith` field from every
 * catalog component. Compatibility is now implied by category, so the field
 * is no longer part of the model.
 *
 * Idempotent: running it again is a no-op.
 * Usage: npm run migrate:drop-compatible-with
 */
import mongoose from 'mongoose';
import { ComponentModel } from '../adapters/persistence/schemas/componentSchema';

const MONGO_URI = process.env['CATALOG_MONGO_URI'] ?? process.env['MONGO_URI'] ?? 'mongodb://localhost:27017/kompozer-catalog';

async function migrate(): Promise<void> {
  console.log(`[migrate] Connessione a MongoDB: ${MONGO_URI}`);
  await mongoose.connect(MONGO_URI);

  // strict: false, otherwise Mongoose strips $unset of a path no longer in the schema.
  const result = await ComponentModel.updateMany(
    { compatibleWith: { $exists: true } },
    { $unset: { compatibleWith: '' } },
    { strict: false },
  );

  console.log(`[migrate] compatibleWith rimosso da ${result.modifiedCount} componenti`);
  await mongoose.disconnect();
}

migrate().catch(async (err: unknown) => {
  console.error('[migrate] errore:', err);
  try {
    await mongoose.disconnect();
  } catch {
    // noop
  }
  process.exit(1);
});
