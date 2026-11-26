const { User, Bill, Comment } = require('./models');

const STATUS_LABELS = {
    first_reading: 'First Reading',
    second_reading: 'Second Reading',
    public_hearing: 'Public Hearing',
    voting: 'Voting',
    passed: 'Passed',
    rejected: 'Rejected',
};

function statusLabel(status) {
    return STATUS_LABELS[status] || (status ? status.charAt(0).toUpperCase() + status.slice(1) : '');
}

/** Valid next-stage options for a bill currently at `status` */
function nextStageOptions(status) {
    switch (status) {
        case 'first_reading': return { second_reading: 'Move to Second Reading' };
        case 'second_reading': return { public_hearing: 'Move to Public Hearing' };
        case 'public_hearing': return { voting: 'Move to Voting' };
        case 'voting': return { passed: 'Pass the Bill', rejected: 'Reject the Bill' };
        default: return {};
    }
}

/** Convert a lean document's `_id` to `id` */
function withId(doc) {
    if (!doc) return doc;
    const { _id, ...rest } = doc;
    return { id: _id, ...rest };
}

/** Map of user id -> full_name for the given ids */
async function userNames(ids) {
    const unique = [...new Set(ids.filter((v) => v !== null && v !== undefined))];
    if (unique.length === 0) return {};
    const users = await User.find({ _id: { $in: unique } }, { full_name: 1 }).lean();
    return Object.fromEntries(users.map((u) => [u._id, u.full_name]));
}

/** Dashboard statistics shared by the home page, public portal and dashboards */
async function getDashboardStats() {
    const [total_bills, pending, passed, rejected, comments] = await Promise.all([
        Bill.countDocuments(),
        Bill.countDocuments({ status: { $nin: ['passed', 'rejected'] } }),
        Bill.countDocuments({ status: 'passed' }),
        Bill.countDocuments({ status: 'rejected' }),
        Comment.countDocuments(),
    ]);
    return { total_bills, pending, passed, rejected, comments };
}

module.exports = { statusLabel, nextStageOptions, withId, userNames, getDashboardStats };
