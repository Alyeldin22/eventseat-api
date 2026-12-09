import { type InferSchemaType, model, Schema, type Types } from 'mongoose';

const refreshTokenSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    familyId: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    replacedByHash: { type: String, default: null },
    userAgent: { type: String, default: null, maxlength: 512 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

// MongoDB deletes tokens once they expire. Revoked tokens are kept until then
// so that replaying one is still recognised as reuse.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type RefreshTokenDocument = InferSchemaType<typeof refreshTokenSchema> & {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  createdAt: Date;
};

export const RefreshTokenModel = model('RefreshToken', refreshTokenSchema);
