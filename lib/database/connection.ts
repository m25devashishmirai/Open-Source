import mongoose from "mongoose";

let connection: Promise<typeof mongoose> | null = null;

export async function connectDatabase(): Promise<typeof mongoose | null> {
  const uri = process.env.MONGODB_URI;
  if (!uri) return null;
  if (mongoose.connection.readyState === 1) return mongoose;
  connection ??= mongoose.connect(uri, { serverSelectionTimeoutMS: 5_000 });
  try {
    return await connection;
  } catch (error) {
    connection = null;
    throw error;
  }
}
