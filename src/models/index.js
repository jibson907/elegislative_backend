/**
 * MongoDB models. Each collection mirrors a table from the original MySQL
 * database. Numeric `_id`s are kept (and generated via the `counters`
 * collection) so that existing references (sponsor_id, bill_id, ...) and
 * URLs (e.g. bill?id=4) continue to work after the migration.
 */
const mongoose = require('mongoose');
const { Schema } = mongoose;

const STAGES = ['first_reading', 'second_reading', 'public_hearing', 'voting', 'passed', 'rejected'];

// ---------------------------------------------------------------- counters
const counterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
const Counter = mongoose.model('Counter', counterSchema, 'counters');

async function nextId(name) {
    const c = await Counter.findOneAndUpdate(
        { _id: name },
        { $inc: { seq: 1 } },
        { new: true, upsert: true }
    );
    return c.seq;
}

const timestamps = (created, updated) => ({ timestamps: { createdAt: created, updatedAt: updated } });

// ---------------------------------------------------------------- users
const userSchema = new Schema({
    _id: Number,
    full_name: { type: String, required: true, maxlength: 150 },
    email: { type: String, required: true, unique: true, maxlength: 150 },
    password: { type: String, required: true },
    role: { type: String, enum: ['admin', 'member'], default: 'member', required: true },
    is_speaker: { type: Number, default: 0 },
    constituency: { type: String, default: null },
    phone: { type: String, default: null },
    status: { type: String, enum: ['active', 'inactive'], default: 'active', required: true },
}, { versionKey: false, ...timestamps('created_at', false) });
const User = mongoose.model('User', userSchema, 'users');

// ---------------------------------------------------------------- bills
const billSchema = new Schema({
    _id: Number,
    bill_number: { type: String, default: null },
    title: { type: String, required: true, maxlength: 255 },
    description: { type: String, required: true },
    sponsor_id: { type: Number, default: null, index: true },
    status: { type: String, enum: STAGES, default: 'first_reading', required: true },
}, { versionKey: false, ...timestamps('created_at', 'updated_at') });
billSchema.index({ bill_number: 1 }, { unique: true, partialFilterExpression: { bill_number: { $type: 'string' } } });
const Bill = mongoose.model('Bill', billSchema, 'bills');

// ---------------------------------------------------------------- bill_history
const historySchema = new Schema({
    _id: Number,
    bill_id: { type: Number, required: true, index: true },
    stage: { type: String, enum: STAGES, required: true },
    remarks: { type: String, default: null },
    changed_by: { type: Number, default: null },
}, { versionKey: false, ...timestamps('changed_at', false) });
const BillHistory = mongoose.model('BillHistory', historySchema, 'bill_history');

// ---------------------------------------------------------------- bill_votes
const voteSchema = new Schema({
    _id: Number,
    bill_id: { type: Number, required: true },
    member_id: { type: Number, required: true },
    vote: { type: String, enum: ['support', 'oppose'], required: true },
}, { versionKey: false, ...timestamps('voted_at', false) });
voteSchema.index({ bill_id: 1, member_id: 1 }, { unique: true });
const BillVote = mongoose.model('BillVote', voteSchema, 'bill_votes');

// ---------------------------------------------------------------- comments
const commentSchema = new Schema({
    _id: Number,
    bill_id: { type: Number, required: true, index: true },
    commenter_name: { type: String, required: true, maxlength: 150 },
    commenter_email: { type: String, default: null },
    comment_text: { type: String, required: true },
}, { versionKey: false, ...timestamps('created_at', false) });
const Comment = mongoose.model('Comment', commentSchema, 'comments');

module.exports = { STAGES, Counter, nextId, User, Bill, BillHistory, BillVote, Comment };
