import { model, models, Schema, type Model } from 'mongoose';
import { Role, ROLES } from './user.types.js';

export interface UserDoc {
  email: string;
  name: string;
  role: Role;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDoc>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    role: { type: String, enum: [...ROLES], required: true, default: Role.ATTENDEE },
    // Never returned unless a query asks for it explicitly with select('+passwordHash').
    passwordHash: { type: String, required: true, select: false },
  },
  { timestamps: true, versionKey: false },
);

export const UserModel: Model<UserDoc> =
  (models.User as Model<UserDoc> | undefined) ?? model<UserDoc>('User', userSchema);
