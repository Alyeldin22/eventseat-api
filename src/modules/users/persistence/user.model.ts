import { type InferSchemaType, model, Schema, type Types } from 'mongoose';
import { ROLES } from '../user.types.js';

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    role: { type: String, required: true, enum: ROLES },
    passwordHash: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);

export type UserDocument = InferSchemaType<typeof userSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export const UserModel = model('User', userSchema);
