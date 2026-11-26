/**
 * Migrates the data in the MySQL dump (adamawa_elegislative.sql) into MongoDB.
 *
 *   npm run migrate                      -> uses ../database/adamawa_elegislative.sql
 *   npm run migrate -- path/to/dump.sql  -> uses another dump
 *   npm run migrate -- --dry-run         -> parse only, print what would be imported
 *
 * WARNING: existing documents in the users, bills, bill_history, bill_votes,
 * comments and counters collections are replaced.
 */
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const dumpPath = path.resolve(args.find((a) => !a.startsWith('--')) || path.join(__dirname, '..', 'database', 'adamawa_elegislative.sql'));

// ------------------------------------------------------------- SQL parsing
/** Parse the "( ... ), ( ... );" value list of an INSERT statement */
function parseValues(sql, start) {
    const rows = [];
    let i = start;
    let row = null;
    let field = '';
    let inStr = false;
    let isStr = false;

    const pushField = () => {
        if (isStr) row.push(field);
        else {
            const t = field.trim();
            if (t.toUpperCase() === 'NULL') row.push(null);
            else if (t !== '' && !Number.isNaN(Number(t))) row.push(Number(t));
            else row.push(t);
        }
        field = '';
        isStr = false;
    };

    for (; i < sql.length; i++) {
        const ch = sql[i];
        if (inStr) {
            if (ch === '\\') {
                const n = sql[++i];
                const map = { n: '\n', r: '\r', t: '\t', 0: '\0', Z: '\x1a' };
                field += map[n] !== undefined ? map[n] : n;
            } else if (ch === "'") {
                if (sql[i + 1] === "'") { field += "'"; i++; } else inStr = false;
            } else field += ch;
            continue;
        }
        if (ch === "'") { inStr = true; isStr = true; field = ''; }
        else if (ch === '(' && row === null) { row = []; field = ''; isStr = false; }
        else if (ch === ',' && row !== null) pushField();
        else if (ch === ')' && row !== null) { pushField(); rows.push(row); row = null; }
        else if (ch === ';' && row === null) break;
        else if (row !== null) field += ch;
    }
    return { rows, end: i };
}

function parseDump(sql) {
    const tables = {};
    const autoInc = {};
    const insertRe = /INSERT INTO `?(\w+)`?\s*\(([^)]*)\)\s*VALUES\s*/gi;
    let m;
    while ((m = insertRe.exec(sql)) !== null) {
        const table = m[1];
        const cols = m[2].split(',').map((c) => c.trim().replace(/`/g, ''));
        const { rows, end } = parseValues(sql, insertRe.lastIndex);
        insertRe.lastIndex = end;
        tables[table] = (tables[table] || []).concat(rows.map((r) => Object.fromEntries(cols.map((c, idx) => [c, r[idx]]))));
    }
    const aiRe = /ALTER TABLE `?(\w+)`?\s+MODIFY[^;]*AUTO_INCREMENT=(\d+)/gi;
    while ((m = aiRe.exec(sql)) !== null) autoInc[m[1]] = parseInt(m[2], 10);
    return { tables, autoInc };
}

// MySQL dump uses time_zone = "+00:00", so the timestamps are UTC
const toDate = (v) => (v ? new Date(String(v).replace(' ', 'T') + 'Z') : new Date());

// ------------------------------------------------------------- transform
function transform({ tables }) {
    const t = (name) => tables[name] || [];
    return {
        users: t('users').map((u) => ({
            _id: u.id,
            full_name: u.full_name,
            email: u.email,
            password: String(u.password).replace(/^\$2y\$/, '$2b$'),
            role: u.role,
            is_speaker: u.is_speaker ? 1 : 0,
            constituency: u.constituency,
            phone: u.phone,
            status: u.status,
            created_at: toDate(u.created_at),
        })),
        bills: t('bills').map((b) => ({
            _id: b.id,
            bill_number: b.bill_number,
            title: b.title,
            description: b.description,
            sponsor_id: b.sponsor_id,
            status: b.status,
            created_at: toDate(b.created_at),
            updated_at: toDate(b.updated_at),
        })),
        bill_history: t('bill_history').map((h) => ({
            _id: h.id,
            bill_id: h.bill_id,
            stage: h.stage,
            remarks: h.remarks,
            changed_by: h.changed_by,
            changed_at: toDate(h.changed_at),
        })),
        bill_votes: t('bill_votes').map((v) => ({
            _id: v.id,
            bill_id: v.bill_id,
            member_id: v.member_id,
            vote: v.vote,
            voted_at: toDate(v.voted_at),
        })),
        comments: t('comments').map((c) => ({
            _id: c.id,
            bill_id: c.bill_id,
            commenter_name: c.commenter_name,
            commenter_email: c.commenter_email,
            comment_text: c.comment_text,
            created_at: toDate(c.created_at),
        })),
    };
}

// ------------------------------------------------------------- main
async function main() {
    if (!fs.existsSync(dumpPath)) throw new Error(`SQL dump not found: ${dumpPath}`);
    console.log(`Reading ${dumpPath}`);
    const parsed = parseDump(fs.readFileSync(dumpPath, 'utf8'));
    const data = transform(parsed);

    const counters = Object.keys(data).map((name) => {
        const maxId = data[name].reduce((m, d) => Math.max(m, d._id), 0);
        const ai = parsed.autoInc[name] ? parsed.autoInc[name] - 1 : 0;
        return { _id: name, seq: Math.max(maxId, ai) };
    });

    for (const [name, docs] of Object.entries(data)) console.log(`  ${name.padEnd(13)} ${docs.length} record(s)`);

    if (dryRun) {
        console.log('\nDry run - nothing written. Counters:', counters.map((c) => `${c._id}=${c.seq}`).join(', '));
        console.log(JSON.stringify(data, null, 2));
        return;
    }

    const mongoose = require('mongoose');
    const { connectDB } = require('../src/db');
    const models = require('../src/models');
    await connectDB();

    const byCollection = {
        users: models.User, bills: models.Bill, bill_history: models.BillHistory,
        bill_votes: models.BillVote, comments: models.Comment,
    };

    for (const [name, Model] of Object.entries(byCollection)) {
        await Model.deleteMany({});
        // Insert through the raw collection so the original timestamps are kept as-is
        if (data[name].length) await Model.collection.insertMany(data[name]);
        await Model.syncIndexes();
    }
    await models.Counter.deleteMany({});
    await models.Counter.collection.insertMany(counters);

    console.log('\nMigration complete:');
    for (const [name, Model] of Object.entries(byCollection)) {
        console.log(`  ${name.padEnd(13)} ${await Model.countDocuments()} document(s) in MongoDB`);
    }
    await mongoose.disconnect();
}

main().catch((err) => {
    console.error('Migration failed:', err.message || err);
    process.exit(1);
});
