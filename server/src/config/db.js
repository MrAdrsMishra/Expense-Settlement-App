import mongoose from 'mongoose';
import { env } from './env.js';

let memoryReplSet = null;

/**
 * Connects to MongoDB. Uses MongoMemoryReplSet when USE_MEMORY_DB=true
 * so transactions work locally without an external MongoDB replica set.
 * @param {string} [uriOverride]
 */
export async function connectDB(uriOverride) {
  let uri = uriOverride || env.mongodbUri;

  if (!uriOverride && env.useMemoryDb) {
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    memoryReplSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    uri = memoryReplSet.getUri();
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  return mongoose.connection;
}

/**
 * Ensures all Mongoose schema indexes are created in MongoDB.
 */
export async function ensureIndexes() {
  await Promise.all(
    Object.values(mongoose.models).map((model) => model.createIndexes())
  );
}

/**
 * Closes Mongoose connection and stops any in-memory replica set.
 */
export async function disconnectDB() {
  await mongoose.disconnect();
  if (memoryReplSet) {
    await memoryReplSet.stop();
    memoryReplSet = null;
  }
}
