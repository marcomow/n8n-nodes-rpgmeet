import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// Runs on the built package: npm run build first.
const require = createRequire(import.meta.url);
const {
	boardItems,
	OPERATIONS,
	sceneParts,
	simple,
	toMillis,
} = require('../dist/nodes/RpgMeet/operations.js');
const { withoutPictures } = require('../dist/nodes/RpgMeet/RpgMeet.node.js');
const { flatTables } = require('../dist/nodes/RpgMeet/transport.js');
const { isSigned } = require('../dist/nodes/RpgMeet/signature.js');

test('dates come as ISO text, milliseconds or an n8n date', () => {
	const at = 1799434800000;
	assert.equal(toMillis('2027-01-08T19:00:00Z', 'Europe/Riga'), at);
	assert.equal(toMillis('2027-01-08T21:00:00+02:00', 'UTC'), at);
	assert.equal(toMillis(at, 'UTC'), at);
	assert.equal(toMillis({ toString: () => '2027-01-08T19:00:00.000Z' }, 'Europe/Riga'), at);
	assert.throws(() => toMillis('', 'UTC'), /Not a date/);
});

test('a date without a zone is meant in the time zone of the workflow', () => {
	const iso = (text, zone) => new Date(toMillis(text, zone)).toISOString();
	assert.equal(iso('2027-01-08T21:00:00', 'Europe/Riga'), '2027-01-08T19:00:00.000Z');
	assert.equal(iso('2027-07-08 21:00:00', 'Europe/Riga'), '2027-07-08T18:00:00.000Z');
	assert.equal(iso('2027-01-08T19:00', 'America/New_York'), '2027-01-09T00:00:00.000Z');
	// Clocks went forward at 03:00 that night.
	assert.equal(iso('2027-03-28T04:30:00', 'Europe/Riga'), '2027-03-28T01:30:00.000Z');
	assert.equal(iso('2027-03-28T02:30:00', 'Europe/Riga'), '2027-03-28T00:30:00.000Z');
});

test('a scene leaves out what was not filled in; a picture beats a built-in background', () => {
	assert.deepEqual(sceneParts({}), {});
	assert.deepEqual(sceneParts({ background: 'tavern', music: 'https://youtu.be/x' }), {
		background: { id: 'tavern' },
		music: { url: 'https://youtu.be/x', playing: true },
	});
	assert.deepEqual(sceneParts({ background: 'tavern', backgroundImage: 'find: inn' }), {
		background: { id: 'custom', image: 'find: inn' },
	});
	const items = boardItems({ boardNotes: 'one\n\n two ', boardPictures: 'find: sailor' });
	assert.deepEqual(
		items.map((i) => [i.kind, i.x]),
		[
			['note', 0],
			['note', 220],
			['picture', 440],
		],
	);
});

test('my tables come once each, with the label', () => {
	const tables = flatTables({
		owned: [{ id: 'u1', name: 'dragons', label: 'Mine', status: 'active' }],
		recent: [
			{ table: 'dragons', tableId: 'u1', name: 'dragons', label: 'Mine' },
			{ table: 'abc-defg-hij', tableId: '', name: null, label: null },
		],
	});
	assert.deepEqual(
		tables.map((t) => [t.table, t.owner]),
		[
			['dragons', true],
			['abc-defg-hij', false],
		],
	);
});

test('every operation has a method and a path of the API', () => {
	for (const [resource, operations] of Object.entries(OPERATIONS)) {
		for (const [operation, op] of Object.entries(operations)) {
			assert.match(op.method, /^(GET|POST|PUT|PATCH|DELETE)$/, `${resource}.${operation}`);
			const path = typeof op.path === 'string' ? op.path : op.path(() => 'a b/c');
			assert.ok(path === '' || path.startsWith('/'), `${resource}.${operation}`);
			assert.ok(!path.includes('a b'), `${resource}.${operation} escapes names`);
		}
	}
});

test('only a body signed with the secret is let in', () => {
	const body = Buffer.from('{"event":"table.opened"}');
	const good = `sha256=${createHmac('sha256', 's').update(body).digest('hex')}`;
	assert.ok(isSigned('s', body, good));
	assert.ok(!isSigned('other', body, good));
	assert.ok(!isSigned('s', Buffer.from('{}'), good));
	assert.ok(!isSigned('s', body, undefined));
});

test('pictures do not travel through the workflow', () => {
	assert.deepEqual(withoutPictures({ a: { image: 'data:image/png;base64,AAAA' }, text: 'data' }), {
		a: { image: true },
		text: 'data',
	});
});

test('a simplified table names whose turn it is', () => {
	const table = simple({
		people: [{ nickname: 'Mara', peerId: 'x' }],
		table: { paused: false, locked: false },
		background: { id: 'tavern' },
		music: { playing: false, media: null },
		initiative: { entries: [{ id: '1', name: 'Goblin' }], turn: '1', round: 2 },
		trackers: [],
	});
	assert.equal(table.turn, 'Goblin');
	assert.deepEqual(table.people, ['Mara']);
});
