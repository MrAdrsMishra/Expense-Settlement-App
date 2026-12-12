import mongoose from 'mongoose';

const expensePaymentSchema = new mongoose.Schema(
  {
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
    payerType: {
      type: String,
      enum: ['user', 'external'],
      required: true,
    },
    paidBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    externalPayer: {
      name: { type: String, trim: true, default: '' },
      reference: { type: String, trim: true, default: '' },
    },
    paidTo: {
      type: {
        type: String,
        enum: ['vendor', 'group_member'],
        required: true,
      },
      vendorName: { type: String, trim: true, default: '' },
      memberId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    status: {
      type: String,
      enum: ['pending_approval', 'verified', 'declined', 'cancelled', 'reversed'],
      default: 'pending_approval',
    },
    approvalVersion: {
      type: Number,
      required: true,
      default: 1,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    declinedAt: {
      type: Date,
      default: null,
    },
    declinedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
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

expensePaymentSchema.index({ expenseId: 1, status: 1 });
expensePaymentSchema.index({ groupId: 1, status: 1 });

export const ExpensePayment = mongoose.model('ExpensePayment', expensePaymentSchema);
