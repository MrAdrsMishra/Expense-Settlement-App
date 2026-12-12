import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      minlength: 3,
      maxlength: 30,
      match: /^[a-z0-9_]+$/,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    displayName: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    avatarUrl: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ username: 1 }, { unique: true });
userSchema.index({ email: 1 }, { unique: true });

userSchema.pre('validate', function normalizeFields(next) {
  if (typeof this.username === 'string') {
    this.username = this.username.trim().toLowerCase();
  }
  if (typeof this.email === 'string') {
    this.email = this.email.trim().toLowerCase();
  }
  if (!this.displayName && this.username) {
    this.displayName = this.username;
  }
  next();
});

export function toPublicUser(user, { includeEmail = false } = {}) {
  if (!user) return null;
  const obj = {
    id: user._id.toString(),
    username: user.username,
    displayName: user.displayName || user.username,
    avatarUrl: user.avatarUrl || '',
    createdAt: user.createdAt,
  };
  if (includeEmail) {
    obj.email = user.email;
  }
  return obj;
}

export const User = mongoose.model('User', userSchema);
