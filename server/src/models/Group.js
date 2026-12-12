import mongoose from 'mongoose';

const groupSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    currency: {
      type: String,
      enum: ['INR'],
      default: 'INR',
    },
  },
  {
    timestamps: true,
  }
);

groupSchema.index({ updatedAt: -1, _id: -1 });

export const Group = mongoose.model('Group', groupSchema);
