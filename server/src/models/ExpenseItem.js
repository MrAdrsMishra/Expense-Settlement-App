import mongoose from 'mongoose';

const itemParticipantSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    value: {
      type: Number,
      default: 0,
    },
  },
  { _id: false }
);

const expenseItemSchema = new mongoose.Schema(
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
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
    unitPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    baseAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    splitType: {
      type: String,
      enum: ['equal', 'percentage', 'shares', 'custom', 'assigned'],
      required: true,
    },
    participants: {
      type: [itemParticipantSchema],
      required: true,
      validate: {
        validator(val) {
          return Array.isArray(val) && val.length > 0;
        },
        message: 'Item must have at least one participant',
      },
    },
    status: {
      type: String,
      enum: ['active', 'voided'],
      default: 'active',
    },
  },
  {
    timestamps: true,
  }
);

expenseItemSchema.index({ expenseId: 1, status: 1 });

export const ExpenseItem = mongoose.model('ExpenseItem', expenseItemSchema);
