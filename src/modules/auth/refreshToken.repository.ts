import type { Model, Types } from 'mongoose';
import { isObjectIdString } from '../../infrastructure/database/mongoErrors.js';
import { RefreshTokenModel, type RefreshTokenDoc } from './refreshToken.model.js';
import type {
  NewRefreshToken,
  RefreshTokenRecord,
  RefreshTokenRepository,
} from './refreshToken.types.js';

type StoredToken = RefreshTokenDoc & { _id: Types.ObjectId };

function toRecord(doc: StoredToken): RefreshTokenRecord {
  return {
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    familyId: doc.familyId,
    tokenHash: doc.tokenHash,
    expiresAt: doc.expiresAt,
    createdAt: doc.createdAt,
    rotatedAt: doc.rotatedAt ?? null,
    revokedAt: doc.revokedAt ?? null,
    userAgent: doc.userAgent ?? null,
  };
}

export class MongoRefreshTokenRepository implements RefreshTokenRepository {
  constructor(private readonly model: Model<RefreshTokenDoc> = RefreshTokenModel) {}

  async create(data: NewRefreshToken): Promise<RefreshTokenRecord> {
    const doc = await this.model.create({ ...data, rotatedAt: null, revokedAt: null });
    return toRecord(doc);
  }

  async findByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const doc = await this.model.findOne({ tokenHash }).lean<StoredToken>().exec();
    return doc ? toRecord(doc) : null;
  }

  async markRotated(id: string, at: Date): Promise<boolean> {
    if (!isObjectIdString(id)) {
      return false;
    }
    const result = await this.model
      .updateOne({ _id: id, rotatedAt: null, revokedAt: null }, { $set: { rotatedAt: at } })
      .exec();
    return result.modifiedCount === 1;
  }

  async revokeFamily(familyId: string, at: Date): Promise<number> {
    const result = await this.model
      .updateMany({ familyId, revokedAt: null }, { $set: { revokedAt: at } })
      .exec();
    return result.modifiedCount;
  }

  async revokeAllForUser(userId: string, at: Date): Promise<number> {
    if (!isObjectIdString(userId)) {
      return 0;
    }
    const result = await this.model
      .updateMany({ userId, revokedAt: null }, { $set: { revokedAt: at } })
      .exec();
    return result.modifiedCount;
  }
}
