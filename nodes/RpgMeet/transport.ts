import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	ILoadOptionsFunctions,
	INodeListSearchResult,
	INodeProperties,
	INodePropertyOptions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

type Context = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions;

/** The refusal the API explains itself with ({error: {code, message}}), wherever n8n keeps the body. */
function refusal(error: unknown): string | undefined {
	const e = error as {
		response?: { data?: unknown; body?: unknown };
		context?: { data?: unknown };
	};
	for (const body of [e.response?.data, e.response?.body, e.context?.data]) {
		const message = (body as { error?: { message?: unknown } } | undefined)?.error?.message;
		if (typeof message === 'string') return message;
	}
	return undefined;
}

/** One call to the RPG Meet API; `path` comes after /api/v1. */
export async function rpgMeetRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
	itemIndex?: number,
): Promise<unknown> {
	const { baseUrl } = await this.getCredentials<{ baseUrl: string }>('rpgMeetApi', itemIndex);
	try {
		return await this.helpers.httpRequestWithAuthentication.call(this, 'rpgMeetApi', {
			method,
			url: `${baseUrl}${path}`,
			body,
			qs,
			json: true,
		});
	} catch (error) {
		const message = refusal(error);
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			itemIndex,
			...(message ? { message } : {}),
		});
	}
}

export const tablePath = (table: string) => `/tables/${encodeURIComponent(table.trim())}`;

export interface Tables {
	owned: Array<{ id: string; name: string | null; label: string | null; status: string }>;
	recent: Array<{ table: string; tableId: string; name: string | null; label: string | null }>;
}

/** My tables as one list, each once: a table I own and sat at lately comes in both lists. */
export function flatTables({ owned, recent }: Tables) {
	const mine = owned.map((t) => ({ ...t, table: t.name ?? t.id, owner: true }));
	const seen = new Set(mine.flatMap((t) => [t.table, t.id]));
	return [
		...mine,
		...recent
			.filter((t) => !seen.has(t.table) && !(t.name && seen.has(t.name)))
			.map((t) => ({ ...t, owner: false })),
	];
}

export async function searchTables(
	this: ILoadOptionsFunctions,
	filter = '',
): Promise<INodeListSearchResult> {
	const tables = flatTables((await rpgMeetRequest.call(this, 'GET', '/me/tables')) as Tables);
	const results = tables.map((t) => ({
		name: t.label ? `${t.label} (${t.table})` : t.table,
		value: t.table,
	}));
	return { results: results.filter((r) => r.name.toLowerCase().includes(filter.toLowerCase())) };
}

export async function getScenes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const table = this.getNodeParameter('table', '', { extractValue: true }) as string;
	if (!table) return [];
	const { scenes } = (await rpgMeetRequest.call(this, 'GET', `${tablePath(table)}/scenes`)) as {
		scenes: Array<{ name: string }>;
	};
	return scenes.map(({ name }) => ({ name, value: name }));
}

export const tableField: INodeProperties = {
	displayName: 'Table',
	name: 'table',
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description: 'A table you own or have sat at',
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchTables', searchable: true },
		},
		{
			displayName: 'By Name or Code',
			name: 'id',
			type: 'string',
			placeholder: 'e.g. abc-defg-hij',
		},
		{
			displayName: 'By Link',
			name: 'url',
			type: 'string',
			placeholder: 'e.g. https://rpgmeet.app/?room=abc-defg-hij',
			extractValue: { type: 'regex', regex: '[?&]room=([^&#]+)' },
		},
	],
};
