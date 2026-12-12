import mongoose from 'mongoose';

const adjustmentSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['tax', 'discount', 'service_charge'],
      required: true,
    },
    calculationType: {
      type: String,
      enum: ['fixed', 'percentage'],
      required: true,
    },
    value: {
      type: Number,
      required: true,
      min: 0,
    },
    amount: {
      type: Number,
      required: true,
    },
    allocationMode: {
      type: String,
      enum: ['proportional', 'equal', 'custom'],
      default: 'proportional',
    },
    customAllocations: [
      {
        _id: false,
        itemIndex: { type: Number },
        expenseItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExpenseItem' },
        amount: { type: Number },
      },
    ],
  },
  { _id: false }
);

const expenseSchema = new mongoose.Schema(
  {
    groupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group',
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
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
    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },
    adjustmentTotal: {
      type: Number,
      required: true,
      default: 0,
    },
    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    adjustments: {
      type: [adjustmentSchema],
      default: [],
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

expenseSchema.index({ groupId: 1, createdAt: -1 });

export const Expense = mongoose.model('Expense', expenseSchema);
