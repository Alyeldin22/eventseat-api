import type {
  NewRefreshToken,
  RefreshTokenRecord,
  RefreshTokenRepository,
} from '../refreshToken.repository.js';
import { type RefreshTokenDocument, RefreshTokenModel } from './refreshToken.model.js';

function toRecord(doc: RefreshTokenDocument): RefreshTokenRecord {
  return {
    id: doc._id.toHexString(),
    userId: doc.userId.toHexString(),
    familyId: doc.familyId,
    tokenHash: doc.tokenHash,
    expiresAt: doc.expiresAt,
    revokedAt: doc.revokedAt ?? null,
    replacedByHash: doc.replacedByHash ?? null,
    userAgent: doc.userAgent ?? null,
    createdAt: doc.createdAt,
  };
}

export class MongoRefreshTokenRepository implements RefreshTokenRepository {
  async create(data: NewRefreshToken): Promise<RefreshTokenRecord> {
    const doc = await RefreshTokenModel.create(data);
    return toRecord(doc.toObject<RefreshTokenDocument>());
  }

  async findByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const doc = await RefreshTokenModel.findOne({ tokenHash }).lean<RefreshTokenDocument>().exec();
    return doc ? toRecord(doc) : null;
  }

  async markRotated(id: string, replacedByHash: string, at: Date): Promise<boolean> {
    // The `revokedAt: null` filter makes check-and-set a single atomic write.
    const result = await RefreshTokenModel.updateOne(
      { _id: id, revokedAt: null },
      { $set: { revokedAt: at, replacedByHash } },
    ).exec();
    return result.modifiedCount === 1;
  }

  async revokeFamily(familyId: string, at: Date): Promise<number> {
    const result = await RefreshTokenModel.updateMany(
      { familyId, revokedAt: null },
      { $set: { revokedAt: at } },
    ).exec();
    return result.modifiedCount;
  }
}
