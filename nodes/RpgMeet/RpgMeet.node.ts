import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { operationProperties, OPERATIONS, type Read, toMillis } from './operations';
import { getScenes, rpgMeetRequest, searchTables, tableField, tablePath } from './transport';

interface Rolls {
	items: Array<IDataObject & { id: number; ts: number }>;
	more: boolean;
}

/** The newest rolls, oldest first: up to `limit`, made after `after`. The API gives them a page at a time, newest page first. */
async function getRolls(
	this: IExecuteFunctions,
	table: string,
	limit: number,
	after: number,
	itemIndex: number,
) {
	let rolls: Rolls['items'] = [];
	let page: Rolls;
	do {
		page = (await rpgMeetRequest.call(
			this,
			'GET',
			`${tablePath(table)}/rolls`,
			undefined,
			rolls.length ? { before: rolls[0].id } : undefined,
			itemIndex,
		)) as Rolls;
		rolls = [...page.items, ...rolls];
	} while (page.more && page.items.length && rolls.length < limit && rolls[0].ts > after);
	return rolls.filter((r) => r.ts > after).slice(-limit);
}

/** A picture comes as megabytes of text: `true` stands for it, as in the trigger's events. */
export const withoutPictures = (json: IDataObject): IDataObject =>
	JSON.parse(JSON.stringify(json), (_, v) =>
		typeof v === 'string' && v.startsWith('data:image/') ? true : v,
	);

// Programmatic: the roll history is paged by the oldest roll's ID, and dates go out as numbers.
export class RpgMeet implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'RPG Meet',
		name: 'rpgMeet',
		icon: { light: 'file:../../icons/rpgmeet.svg', dark: 'file:../../icons/rpgmeet.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Plan sessions, prepare scenes and act at your RPG Meet table',
		defaults: { name: 'RPG Meet' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'rpgMeetApi', required: true }],
		codex: { categories: ['Communication', 'Productivity'] },
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Board', value: 'board' },
					{ name: 'Initiative', value: 'initiative' },
					{ name: 'Roll', value: 'roll' },
					{ name: 'Scene', value: 'scene' },
					{ name: 'Session', value: 'session' },
					{ name: 'Table', value: 'table' },
					{ name: 'Tracker', value: 'tracker' },
				],
				default: 'scene',
			},
			...operationProperties.filter((p) => p.name === 'operation'),
			{
				...tableField,
				displayOptions: {
					show: { resource: Object.keys(OPERATIONS).filter((r) => r !== 'table') },
				},
			},
			{
				...tableField,
				displayOptions: { show: { resource: ['table'], operation: ['get', 'label'] } },
			},
			...operationProperties.filter((p) => p.name !== 'operation'),
		],
	};

	methods = { listSearch: { searchTables }, loadOptions: { getScenes } };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const op = OPERATIONS[resource][operation];
				const read: Read = <T>(name: string, fallback?: T) =>
					this.getNodeParameter(name, i, fallback, { extractValue: name === 'table' }) as T;

				let answer: unknown;
				if (resource === 'roll' && operation === 'getAll') {
					const after = read('after', '');
					answer = await getRolls.call(
						this,
						read<string>('table'),
						read<boolean>('returnAll') ? Infinity : read<number>('limit'),
						after ? toMillis(after, this.getTimezone()) : 0,
						i,
					);
				} else {
					const path = typeof op.path === 'string' ? op.path : op.path(read);
					answer = await rpgMeetRequest.call(
						this,
						op.method,
						op.account ? path : `${tablePath(read<string>('table'))}${path}`,
						op.body?.(read, this.getTimezone()),
						undefined,
						i,
					);
					if (op.output) answer = op.output(answer as never, read);
				}
				// null: nothing planned, so no item.
				for (const json of (Array.isArray(answer)
					? answer
					: answer
						? [answer]
						: []) as IDataObject[]) {
					out.push({ json: withoutPictures(json), pairedItem: { item: i } });
				}
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}
		return [out];
	}
}
