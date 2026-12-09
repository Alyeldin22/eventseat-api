import mongoose from 'mongoose';
import type { DatabaseHealthIndicator } from '../../modules/health/health.types.js';
import type { Logger } from '../../shared/logger/logger.js';

const { connected: CONNECTED, disconnected: DISCONNECTED } = mongoose.ConnectionStates;

export interface MongoConnectionOptions {
  uri: string;
  logger: Logger;
  autoIndex: boolean;
  serverSelectionTimeoutMS?: number;
}

/**
 * Singleton wrapper around the Mongoose connection: the process must share one
 * connection pool, so the constructor is private and `getInstance` returns the
 * same object every time. Also acts as the database health indicator.
 */
export class MongoConnection implements DatabaseHealthIndicator {
  private static instance: MongoConnection | undefined;
  private listenersAttached = false;

  private constructor(private readonly options: MongoConnectionOptions) {}

  static getInstance(options: MongoConnectionOptions): MongoConnection {
    MongoConnection.instance ??= new MongoConnection(options);
    return MongoConnection.instance;
  }

  /** Test-only hook so suites can start from a clean slate. */
  static async resetInstance(): Promise<void> {
    await MongoConnection.instance?.disconnect();
    MongoConnection.instance = undefined;
  }

  async connect(): Promise<void> {
    if (this.isConnected()) {
      return;
    }
    this.attachListeners();
    mongoose.set('strictQuery', true);
    await mongoose.connect(this.options.uri, {
      autoIndex: this.options.autoIndex,
      serverSelectionTimeoutMS: this.options.serverSelectionTimeoutMS ?? 5_000,
    });
  }

  async disconnect(): Promise<void> {
    if (mongoose.connection.readyState !== DISCONNECTED) {
      await mongoose.disconnect();
    }
  }

  isConnected(): boolean {
    return mongoose.connection.readyState === CONNECTED;
  }

  /** Round-trips a `ping` command and returns the latency in milliseconds. */
  async ping(): Promise<number> {
    const db = mongoose.connection.db;
    if (!db || !this.isConnected()) {
      throw new Error('MongoDB is not connected');
    }
    const startedAt = performance.now();
    await db.command({ ping: 1 });
    return Math.round((performance.now() - startedAt) * 100) / 100;
  }

  private attachListeners(): void {
    if (this.listenersAttached) {
      return;
    }
    this.listenersAttached = true;
    const { logger } = this.options;
    mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
    mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
    mongoose.connection.on('error', (error: unknown) =>
      logger.error({ err: error }, 'MongoDB error'),
    );
  }
}
