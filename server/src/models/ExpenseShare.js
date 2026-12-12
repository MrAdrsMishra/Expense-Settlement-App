import mongoose from 'mongoose';

const expenseShareSchema = new mongoose.Schema(
  {
    expenseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Expense',
      required: true,
    },
    expenseItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ExpenseItem',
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
    baseShare: {
      type: Number,
      required: true,
    },
    adjustmentShare: {
      type: Number,
      required: true,
      default: 0,
    },
    finalShare: {
      type: Number,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

expenseShareSchema.index({ expenseItemId: 1, userId: 1 }, { unique: true });
expenseShareSchema.index({ groupId: 1, userId: 1 });

export const ExpenseShare = mongoose.model('ExpenseShare', expenseShareSchema);
