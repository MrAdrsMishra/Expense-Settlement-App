import mongoose from 'mongoose';
import { env } from './env.js';

/**
 * Connects directly to the configured cloud MongoDB URI without any local fallback.
 * @param {string} [uriOverride]
 */
export async function connectDB(uriOverride) {
  const uri = uriOverride || env.mongodbUri;
  if (!uri) {
    throw new Error('MONGODB_URI is required. Configure your cloud MongoDB connection string in server/.env.');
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
 * Closes the Mongoose connection.
 */
export async function disconnectDB() {
  await mongoose.disconnect();
}
