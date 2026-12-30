import type { IDataObject, IHttpRequestMethods, INodeProperties } from 'n8n-workflow';
import { flatTables, type Tables } from './transport';

/** Reads a parameter of the item being worked on. */
export type Read = <T>(name: string, fallback?: T) => T;

export interface Operation {
	name: string;
	description: string;
	/** Sentence shown in the node picker. */
	action: string;
	method: IHttpRequestMethods;
	/** Path after the table; for `account` operations, after /api/v1. */
	path: string | ((read: Read) => string);
	account?: true;
	body?: (read: Read, timezone: string) => IDataObject;
	/** The part of the answer that becomes the output: one item, or an item per entry of a list. */
	output?: (answer: never, read: Read) => unknown;
	fields?: INodeProperties[];
}

const scenePath = (read: Read) => `/scenes/${encodeURIComponent(read<string>('scene'))}`;

/** Without what was left empty. */
export const given = (values: IDataObject): IDataObject =>
	Object.fromEntries(
		Object.entries(values).filter(([, v]) => v !== '' && v !== undefined && v !== null),
	);

const lines = (text: unknown) =>
	String(text ?? '')
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);

/** What the clock shows in `timeZone` at `ms`, read as if it were UTC. */
const wallClock = (ms: number, timeZone: string) =>
	Date.parse(new Date(ms).toLocaleString('sv-SE', { timeZone }).replace(' ', 'T') + 'Z');

/**
 * A date n8n gives: ISO text, epoch milliseconds or a Luxon DateTime. The date
 * picker writes no zone: that time is meant in the workflow's time zone.
 */
export function toMillis(date: unknown, timeZone: string): number {
	const text = String(date);
	if (/^\d{12,}$/.test(text)) return Number(text);
	const local = /^\d{4}-\d\d-\d\d([T ]\d\d:\d\d(:\d\d(\.\d+)?)?)?$/.test(text);
	const ms = Date.parse(local ? `${text.slice(0, 10)}T${text.slice(11) || '00:00'}Z` : text);
	if (Number.isNaN(ms)) throw new Error(`Not a date: ${text}`);
	if (!local) return ms;
	// Twice, for a time close to a clock change.
	const guess = ms - (wallClock(ms, timeZone) - ms);
	return ms - (wallClock(guess, timeZone) - guess);
}

const background = (image: unknown, id: unknown): IDataObject | undefined =>
	image ? { id: 'custom', image } : id ? { id } : undefined;

/** Background and music as set_scene and save_scene take them. */
export const sceneParts = (o: IDataObject): IDataObject =>
	given({
		background: background(o.backgroundImage, o.background),
		music: o.music ? { url: o.music, playing: true } : undefined,
	});

/** Notes and pictures side by side, so that nothing covers another. */
export const boardItems = (o: IDataObject): IDataObject[] => {
	const items = [
		...lines(o.boardNotes).map((text) => ({ kind: 'note', text, w: 200, h: 140 })),
		...lines(o.boardPictures).map((image) => ({ kind: 'picture', image, w: 320, h: 240 })),
	];
	let x = 0;
	return items.map((item) => {
		const at = { ...item, x, y: 0 };
		x += item.w + 20;
		return at;
	});
};

interface State {
	people: Array<{ nickname: string }>;
	table: { paused: boolean; locked: boolean };
	background: { id: string };
	music: { playing: boolean; media: { provider: string; id: string } | null };
	initiative: { entries: Array<{ id: string; name: string }>; turn: string | null; round: number };
	trackers: IDataObject[];
}

/** What a workflow most often asks about a table. */
export const simple = ({ people, table, background, music, initiative, trackers }: State) => ({
	people: people.map((p) => p.nickname),
	turn: initiative.entries.find((e) => e.id === initiative.turn)?.name ?? null,
	round: initiative.round,
	turnOrder: initiative.entries.map((e) => e.name),
	trackers,
	background: background.id,
	musicPlaying: music.playing,
	paused: table.paused,
	locked: table.locked,
});

const pictureHelp =
	'A link to a picture, or "find: " and what it shows in English to get a freely licensed one, like "find: old lighthouse at night"';

const sceneFields: INodeProperties[] = [
	{
		displayName: 'Background',
		name: 'background',
		type: 'options',
		default: 'tavern',
		description: 'One of the built-in backgrounds. A background picture takes its place.',
		options: [
			{ name: 'Felt', value: 'felt' },
			{ name: 'None', value: 'none' },
			{ name: 'Parchment', value: 'parchment' },
			{ name: 'Slate', value: 'slate' },
			{ name: 'Starry', value: 'starry' },
			{ name: 'Tavern', value: 'tavern' },
			{ name: 'Wood', value: 'wood' },
		],
	},
	{
		displayName: 'Background Picture',
		name: 'backgroundImage',
		type: 'string',
		default: '',
		placeholder: 'e.g. find: old lighthouse at night',
		description: pictureHelp,
	},
	{
		displayName: 'Music Link',
		name: 'music',
		type: 'string',
		default: '',
		placeholder: 'e.g. https://www.youtube.com/watch?v=...',
		description: 'A YouTube or Spotify link that plays for everyone',
	},
];

const sceneField: INodeProperties = {
	displayName: 'Scene Name or ID',
	name: 'scene',
	type: 'options',
	typeOptions: { loadOptionsMethod: 'getScenes', loadOptionsDependsOn: ['table.value'] },
	default: '',
	required: true,
	description:
		'One of your saved scenes at this table. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};

const place: INodeProperties = {
	displayName: 'Additional Fields',
	name: 'additionalFields',
	type: 'collection',
	placeholder: 'Add Field',
	default: {},
	options: [
		{
			displayName: 'Height',
			name: 'h',
			type: 'number',
			default: 240,
			description: 'Height on the board, in pixels at 100% zoom',
		},
		{
			displayName: 'Hidden',
			name: 'hidden',
			type: 'boolean',
			default: false,
			description: 'Whether only you see it until you reveal it',
		},
		{
			displayName: 'Left',
			name: 'x',
			type: 'number',
			default: 0,
			description: 'Position from the left of the board',
		},
		{
			displayName: 'Top',
			name: 'y',
			type: 'number',
			default: 0,
			description: 'Position from the top of the board',
		},
		{
			displayName: 'Width',
			name: 'w',
			type: 'number',
			default: 320,
			description: 'Width on the board, in pixels at 100% zoom',
		},
	],
};

export const OPERATIONS: Record<string, Record<string, Operation>> = {
	board: {
		addNote: {
			name: 'Add Note',
			description: 'Put a note on the shared board',
			action: 'Add note to board',
			method: 'POST',
			path: '/board/items',
			body: (read) => ({
				...{ x: 0, y: 0, w: 200, h: 140 },
				...read<IDataObject>('additionalFields', {}),
				kind: 'note',
				text: read<string>('text'),
			}),
			fields: [
				{
					displayName: 'Text',
					name: 'text',
					type: 'string',
					typeOptions: { rows: 3 },
					default: '',
					required: true,
					description: 'What the note says, up to 500 characters',
				},
				place,
			],
		},
		addPicture: {
			name: 'Add Picture',
			description: 'Put a picture on the shared board',
			action: 'Add picture to board',
			method: 'POST',
			path: '/board/items',
			body: (read) => ({
				...{ x: 0, y: 0, w: 320, h: 240 },
				...read<IDataObject>('additionalFields', {}),
				...given({ text: read<string>('caption', '') }),
				kind: 'picture',
				image: read<string>('image'),
			}),
			fields: [
				{
					displayName: 'Picture',
					name: 'image',
					type: 'string',
					default: '',
					required: true,
					placeholder: 'e.g. find: old lighthouse at night',
					description: pictureHelp,
				},
				{
					displayName: 'Caption',
					name: 'caption',
					type: 'string',
					default: '',
					description: 'A short name shown on the picture',
				},
				place,
			],
		},
		getAll: {
			name: 'Get Many',
			description: 'Get what is on the shared board',
			action: 'Get many board items',
			method: 'GET',
			path: '/board/items',
		},
	},
	initiative: {
		add: {
			name: 'Add',
			description: 'Add a character or creature to the turn order',
			action: 'Add to turn order',
			method: 'POST',
			path: '/initiative/entries',
			body: (read) => ({ name: read<string>('name'), owner: read<string>('owner') }),
			fields: [
				{
					displayName: 'Name',
					name: 'name',
					type: 'string',
					default: '',
					required: true,
					placeholder: 'e.g. Goblin',
				},
				{
					displayName: 'Played By',
					name: 'owner',
					type: 'string',
					default: 'GM',
					required: true,
					description: "The player's character or nickname at the table, or GM",
				},
			],
		},
		clear: {
			name: 'Clear',
			description: 'Empty the turn order',
			action: 'Clear turn order',
			method: 'POST',
			path: '/initiative/clear',
		},
		get: {
			name: 'Get',
			description: 'Get the turn order, whose turn it is and the round',
			action: 'Get turn order',
			method: 'GET',
			path: '/initiative',
		},
		next: {
			name: 'Next Turn',
			description: 'Move on to the next turn',
			action: 'Go to next turn',
			method: 'POST',
			path: '/initiative/next',
		},
	},
	roll: {
		create: {
			name: 'Create',
			description: 'Roll dice at the table',
			action: 'Roll dice',
			method: 'POST',
			path: '/rolls',
			body: (read) => ({
				formula: read<string>('formula'),
				hidden: read<boolean>('hidden', false),
			}),
			fields: [
				{
					displayName: 'Formula',
					name: 'formula',
					type: 'string',
					default: '1d20',
					required: true,
					placeholder: 'e.g. 2d6+3',
				},
				{
					displayName: 'Hidden',
					name: 'hidden',
					type: 'boolean',
					default: false,
					description: 'Whether only you see the roll',
				},
			],
		},
		// Pages through the history, so the node runs it itself (see getRolls).
		getAll: {
			name: 'Get Many',
			description: 'Get the roll history, for example to write a recap',
			action: 'Get many rolls',
			method: 'GET',
			path: '/rolls',
			fields: [
				{
					displayName: 'Return All',
					name: 'returnAll',
					type: 'boolean',
					default: false,
					description: 'Whether to return all results or only up to a given limit',
				},
				{
					displayName: 'Limit',
					name: 'limit',
					type: 'number',
					typeOptions: { minValue: 1 },
					default: 50,
					description: 'Max number of results to return',
					displayOptions: { show: { returnAll: [false] } },
				},
				{
					displayName: 'After',
					name: 'after',
					type: 'dateTime',
					default: '',
					description: 'Only rolls made after this time, such as the start of the session',
				},
			],
		},
	},
	scene: {
		delete: {
			name: 'Delete',
			description: 'Delete a saved scene',
			action: 'Delete scene',
			method: 'DELETE',
			path: scenePath,
			output: () => ({ deleted: true }),
			fields: [sceneField],
		},
		getAll: {
			name: 'Get Many',
			description: 'Get your saved scenes, in the order they play',
			action: 'Get many scenes',
			method: 'GET',
			path: '/scenes',
			output: ({ scenes, current }: { scenes: Array<{ name: string }>; current?: string }) =>
				scenes.map((s) => ({ ...s, playing: s.name === current })),
		},
		play: {
			name: 'Play',
			description: 'Play a saved scene for everyone at the table',
			action: 'Play scene',
			method: 'POST',
			path: (read) => `${scenePath(read)}/apply`,
			fields: [sceneField],
		},
		playNext: {
			name: 'Play Next',
			description: 'Play the saved scene after the last one',
			action: 'Play next scene',
			method: 'POST',
			path: '/scenes/next',
		},
		save: {
			name: 'Save',
			description: 'Prepare a scene to play later. Only you see it until then.',
			action: 'Save scene',
			method: 'PUT',
			path: (read) => `/scenes/${encodeURIComponent(read<string>('sceneName'))}`,
			body: (read) => {
				const parts = read<IDataObject>('sceneParts', {});
				const board = boardItems(parts);
				return given({
					...sceneParts(parts),
					note: parts.note,
					board: board.length ? board : undefined,
				});
			},
			output: ({ scenes }: { scenes: IDataObject[] }, read: Read) =>
				scenes.filter((s) => s.name === read<string>('sceneName').trim()),
			fields: [
				{
					displayName: 'Scene Name',
					name: 'sceneName',
					type: 'string',
					default: '',
					required: true,
					description: 'A scene with this name is replaced',
				},
				{
					displayName: 'Scene',
					name: 'sceneParts',
					type: 'collection',
					placeholder: 'Add Part',
					default: {},
					description:
						'What the scene brings. Leave it empty to save the background and music that are on the table now.',
					options: [
						...sceneFields.slice(0, 2),
						{
							displayName: 'Board Notes',
							name: 'boardNotes',
							type: 'string',
							typeOptions: { rows: 3 },
							default: '',
							description: 'Notes that appear on the board with the scene, one per line',
						},
						{
							displayName: 'Board Pictures',
							name: 'boardPictures',
							type: 'string',
							typeOptions: { rows: 3 },
							default: '',
							placeholder: 'e.g. find: portrait of a sailor',
							description: `Pictures that appear on the board with the scene, one per line. ${pictureHelp}.`,
						},
						sceneFields[2],
						{
							displayName: 'Note for the Game Master',
							name: 'note',
							type: 'string',
							typeOptions: { rows: 3 },
							default: '',
							description: 'Shown only to you when the scene plays, up to 500 characters',
						},
					],
				},
			],
		},
		set: {
			name: 'Set Now',
			description: 'Change the background and music for everyone right away',
			action: 'Set scene now',
			method: 'PUT',
			path: '/scene',
			body: (read) => sceneParts(read<IDataObject>('sceneNow', {})),
			fields: [
				{
					displayName: 'Scene',
					name: 'sceneNow',
					type: 'collection',
					placeholder: 'Add Part',
					default: {},
					options: sceneFields,
				},
			],
		},
	},
	session: {
		clear: {
			name: 'Cancel',
			description: 'Cancel the next session or its poll',
			action: 'Cancel next session',
			method: 'DELETE',
			path: '/next-session',
			output: () => ({ deleted: true }),
		},
		get: {
			name: 'Get',
			description: 'Get the next session or its poll',
			action: 'Get next session',
			method: 'GET',
			path: '/next-session',
		},
		pick: {
			name: 'Pick Time',
			description: 'End the poll with one of its times',
			action: 'Pick session time',
			method: 'POST',
			path: '/next-session/pick',
			body: (read, timezone) => ({ at: toMillis(read('at'), timezone) }),
			fields: [
				{
					displayName: 'Time',
					name: 'at',
					type: 'dateTime',
					default: '',
					required: true,
					description: 'One of the times on offer',
				},
			],
		},
		set: {
			name: 'Schedule',
			description: 'Set the next session, or ask everyone which time suits them',
			action: 'Schedule session',
			method: 'PUT',
			path: '/next-session',
			body: (read, timezone) => ({
				times:
					read<{ time?: Array<{ start: unknown }> }>('times', {}).time?.map((t) =>
						toMillis(t.start, timezone),
					) ?? [],
				minutes: read<number>('minutes'),
				weekly: read<boolean>('weekly', false),
				timeZone: timezone,
			}),
			fields: [
				{
					displayName: 'Times',
					name: 'times',
					type: 'fixedCollection',
					typeOptions: { multipleValues: true, maxValue: 5 },
					placeholder: 'Add Time',
					default: { time: [{ start: '' }] },
					required: true,
					description: 'One time sets the session. Two to five start a poll at the table.',
					options: [
						{
							displayName: 'Time',
							name: 'time',
							values: [
								{
									displayName: 'Start',
									name: 'start',
									type: 'dateTime',
									default: '',
									required: true,
								},
							],
						},
					],
				},
				{
					displayName: 'Length in Minutes',
					name: 'minutes',
					type: 'number',
					typeOptions: { minValue: 30, maxValue: 720 },
					default: 180,
				},
				{
					displayName: 'Every Week',
					name: 'weekly',
					type: 'boolean',
					default: false,
					description: "Whether it repeats weekly at the same hour, in the workflow's time zone",
				},
			],
		},
	},
	table: {
		get: {
			name: 'Get',
			description: 'Get who is at the table and what is on it',
			action: 'Get table',
			method: 'GET',
			path: '',
			output: (answer: State, read: Read) =>
				read<boolean>('simplify', true) ? simple(answer) : answer,
			fields: [
				{
					displayName: 'Simplify',
					name: 'simplify',
					type: 'boolean',
					default: true,
					description:
						'Whether to return a simplified version of the response instead of the raw data',
				},
			],
		},
		getAll: {
			name: 'Get Many',
			description: 'Get the tables you own and those you sat at lately',
			action: 'Get many tables',
			account: true,
			method: 'GET',
			path: '/me/tables',
			output: (answer: Tables) => flatTables(answer),
		},
		label: {
			name: 'Set Label',
			description: 'Give a table your own name, which only you see',
			action: 'Label table',
			account: true,
			method: 'PUT',
			path: (read) => `/me/labels/${encodeURIComponent(read<string>('table').trim())}`,
			body: (read) => ({ label: read<string>('label') }),
			fields: [
				{
					displayName: 'Label',
					name: 'label',
					type: 'string',
					default: '',
					placeholder: 'e.g. Thursday group',
					description: 'Up to 60 characters. Leave it empty to remove the label.',
				},
			],
		},
	},
	tracker: {
		add: {
			name: 'Add',
			description: 'Add a clock, token count or timer that everyone sees',
			action: 'Add tracker',
			method: 'POST',
			path: '/trackers',
			body: (read) => {
				const kind = read<string>('kind');
				return kind === 'tokens'
					? { kind, name: read<string>('name'), value: read<number>('value') }
					: {
							kind,
							name: read<string>('name'),
							size: read<number>(kind === 'clock' ? 'segments' : 'seconds'),
						};
			},
			// The new one comes last.
			output: ({ trackers }: { trackers: IDataObject[] }) => trackers.slice(-1),
			fields: [
				{
					displayName: 'Kind',
					name: 'kind',
					type: 'options',
					default: 'clock',
					options: [
						{ name: 'Clock', value: 'clock' },
						{ name: 'Timer', value: 'timer' },
						{ name: 'Tokens', value: 'tokens' },
					],
				},
				{
					displayName: 'Name',
					name: 'name',
					type: 'string',
					default: '',
					required: true,
					placeholder: 'e.g. The ritual',
				},
				{
					displayName: 'Segments',
					name: 'segments',
					type: 'options',
					default: 6,
					options: [4, 6, 8, 12].map((n) => ({ name: String(n), value: n })),
					displayOptions: { show: { kind: ['clock'] } },
				},
				{
					displayName: 'Seconds',
					name: 'seconds',
					type: 'number',
					typeOptions: { minValue: 1 },
					default: 300,
					displayOptions: { show: { kind: ['timer'] } },
				},
				{
					displayName: 'Tokens',
					name: 'value',
					type: 'number',
					typeOptions: { minValue: 0 },
					default: 3,
					displayOptions: { show: { kind: ['tokens'] } },
				},
			],
		},
		getAll: {
			name: 'Get Many',
			description: 'Get the clocks, token counts and timers on the table',
			action: 'Get many trackers',
			method: 'GET',
			path: '/trackers',
			output: ({ trackers }: { trackers: IDataObject[] }) => trackers,
		},
	},
};

function operationList(resource: string, operations: Record<string, Operation>): INodeProperties {
	const options = Object.entries(operations).map(([value, { name, description, action }]) => ({
		name,
		value,
		description,
		action,
	}));
	const first = options[0].value;
	return {
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [resource] } },
		options,
		default: first,
	};
}

/** The operation list of each resource, then every operation's own fields. */
export const operationProperties: INodeProperties[] = [
	...Object.entries(OPERATIONS).map(([resource, operations]) =>
		operationList(resource, operations),
	),
	...Object.entries(OPERATIONS).flatMap(([resource, operations]) =>
		Object.entries(operations).flatMap(([operation, { fields = [] }]) =>
			fields.map((field) => ({
				...field,
				displayOptions: {
					show: { ...field.displayOptions?.show, resource: [resource], operation: [operation] },
				},
			})),
		),
	),
];
