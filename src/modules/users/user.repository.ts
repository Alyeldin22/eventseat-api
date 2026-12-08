import type { Model, Types } from 'mongoose';
import {
  isDuplicateKeyError,
  isObjectIdString,
} from '../../infrastructure/database/mongoErrors.js';
import { AppError, ErrorCode } from '../../shared/errors/index.js';
import { UserModel, type UserDoc } from './user.model.js';
import {
  normalizeEmail,
  type NewUser,
  type Role,
  type User,
  type UserCredentials,
  type UserRepository,
} from './user.types.js';

type UserRecord = Omit<UserDoc, 'passwordHash'> & { _id: Types.ObjectId };
type UserRecordWithHash = UserRecord & { passwordHash: string };

function toUser(record: UserRecord): User {
  return {
    id: record._id.toString(),
    email: record.email,
    name: record.name,
    role: record.role,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/** Repository pattern: the only code that knows users live in MongoDB. */
export class MongoUserRepository implements UserRepository {
  constructor(private readonly model: Model<UserDoc> = UserModel) {}

  async create(data: NewUser): Promise<User> {
    try {
      const doc = await this.model.create({ ...data, email: normalizeEmail(data.email) });
      return toUser(doc);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new AppError(ErrorCode.EMAIL_TAKEN, 'An account with this email already exists');
      }
      throw error;
    }
  }

  async findById(id: string): Promise<User | null> {
    if (!isObjectIdString(id)) {
      return null;
    }
    const record = await this.model.findById(id).lean<UserRecord>().exec();
    return record ? toUser(record) : null;
  }

  async findCredentialsByEmail(email: string): Promise<UserCredentials | null> {
    const record = await this.model
      .findOne({ email: normalizeEmail(email) })
      .select('+passwordHash')
      .lean<UserRecordWithHash>()
      .exec();
    return record ? { user: toUser(record), passwordHash: record.passwordHash } : null;
  }

  async updateRole(id: string, role: Role): Promise<User | null> {
    if (!isObjectIdString(id)) {
      return null;
    }
    const record = await this.model
      .findByIdAndUpdate(id, { $set: { role } }, { new: true, runValidators: true })
      .lean<UserRecord>()
      .exec();
    return record ? toUser(record) : null;
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    if (!isObjectIdString(id)) {
      return;
    }
    await this.model.updateOne({ _id: id }, { $set: { passwordHash } }).exec();
  }
}
