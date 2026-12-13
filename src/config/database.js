import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

const STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export async function connectDatabase(uri = env.MONGODB_URI) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 20,
  });
  logger.info({ database: mongoose.connection.name }, 'MongoDB connected');
  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.connection.close(false);
  logger.info('MongoDB connection closed');
}

export function databaseHealth() {
  const readyState = mongoose.connection.readyState;
  return {
    status: readyState === 1 ? 'ok' : 'unavailable',
    state: STATES[readyState] ?? 'unknown',
  };
}

export function isDatabaseReady() {
  return mongoose.connection.readyState === 1;
}
