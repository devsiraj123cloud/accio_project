import mongoose from 'mongoose';

/**
 * Connects to MongoDB using the configured URI.
 * Throws if the connection fails so startup errors are explicit.
 */
export async function connectDB(uri) {
  const mongoUri = uri || process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/krikbuzz_live';
  mongoose.set('strictQuery', true);
  await mongoose.connect(mongoUri);
  return mongoose.connection;
}
