import {
  isDuplicateKeyError,
  isValidObjectId,
} from '../../../infrastructure/database/mongoErrors.js';
import { AppError, ErrorCode } from '../../../shared/errors/index.js';
import type { UserRepository } from '../user.repository.js';
import { type NewUser, type Role, type User, normalizeEmail } from '../user.types.js';
import { type UserDocument, UserModel } from './user.model.js';

function toUser(doc: UserDocument): User {
  return {
    id: doc._id.toHexString(),
    email: doc.email,
    name: doc.name,
    role: doc.role,
    passwordHash: doc.passwordHash,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongoUserRepository implements UserRepository {
  async create(data: NewUser): Promise<User> {
    try {
      const doc = await UserModel.create({ ...data, email: normalizeEmail(data.email) });
      return toUser(doc.toObject<UserDocument>());
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new AppError(
          ErrorCode.EMAIL_ALREADY_REGISTERED,
          'An account with this email already exists',
        );
      }
      throw error;
    }
  }

  async findById(id: string): Promise<User | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await UserModel.findById(id).lean<UserDocument>().exec();
    return doc ? toUser(doc) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const doc = await UserModel.findOne({ email: normalizeEmail(email) })
      .lean<UserDocument>()
      .exec();
    return doc ? toUser(doc) : null;
  }

  async updateRole(id: string, role: Role): Promise<User | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await UserModel.findByIdAndUpdate(id, { role }, { new: true, runValidators: true })
      .lean<UserDocument>()
      .exec();
    return doc ? toUser(doc) : null;
  }
}
