import mongoose from 'mongoose';

const paymentApprovalSchema = new mongoose.Schema(
  {
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ExpensePayment',
      required: true,
    },
    expenseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Expense',
      required: true,
    },
    groupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group',
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    decision: {
      type: String,
      enum: ['pending', 'accepted', 'declined'],
      default: 'pending',
    },
    approvalVersion: {
      type: Number,
      required: true,
      default: 1,
    },
    decidedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

paymentApprovalSchema.index(
  { paymentId: 1, approvalVersion: 1, userId: 1 },
  { unique: true }
);
paymentApprovalSchema.index({ userId: 1, decision: 1 });

export const PaymentApproval = mongoose.model('PaymentApproval', paymentApprovalSchema);
