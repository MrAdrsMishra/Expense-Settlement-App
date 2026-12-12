import mongoose from 'mongoose';

const settlementAllocationSchema = new mongoose.Schema(
  {
    memberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
  },
  { _id: false }
);

const settlementSchema = new mongoose.Schema(
  {
    groupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group',
      required: true,
    },
    paidBy: {
      type: {
        type: String,
        enum: ['user', 'external'],
        required: true,
      },
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      externalName: { type: String, trim: true, default: '' },
    },
    paidTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    allocations: {
      type: [settlementAllocationSchema],
      default: [],
    },
    status: {
      type: String,
      enum: ['pending', 'completed', 'rejected', 'cancelled', 'reversed'],
      default: 'pending',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    reversedAt: {
      type: Date,
      default: null,
    },
    reversalReason: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

settlementSchema.index({ groupId: 1, status: 1 });
settlementSchema.index({ groupId: 1, createdAt: -1 });

export const Settlement = mongoose.model('Settlement', settlementSchema);
