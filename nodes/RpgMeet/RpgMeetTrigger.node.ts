import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { isSigned } from './signature';
import { rpgMeetRequest, searchTables, tableField, tablePath } from './transport';

const hooksPath = (context: IHookFunctions) =>
	`${tablePath(context.getNodeParameter('table', '', { extractValue: true }) as string)}/hooks`;

export class RpgMeetTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'RPG Meet Trigger',
		name: 'rpgMeetTrigger',
		icon: { light: 'file:../../icons/rpgmeet.svg', dark: 'file:../../icons/rpgmeet.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when something happens at your RPG Meet table',
		defaults: { name: 'RPG Meet Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'rpgMeetApi', required: true }],
		codex: { categories: ['Communication', 'Productivity'] },
		webhooks: [
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		],
		properties: [
			tableField,
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['table.opened'],
				options: [
					{
						name: 'Ambience Changed',
						value: 'sounds.changed',
						description: 'The background loops changed',
					},
					{ name: 'Background Changed', value: 'background.changed' },
					{ name: 'Board Changed', value: 'board.changed' },
					{
						name: 'Cards Changed',
						value: 'deck.changed',
						description: 'A shared deck was drawn from or shuffled',
					},
					{
						name: 'Dice Rolled',
						value: 'roll.created',
						description: 'Hidden rolls are never sent',
					},
					{ name: 'Game Set Changed', value: 'gamesets.changed' },
					{ name: 'Music Changed', value: 'music.changed' },
					{
						name: 'Person Changed',
						value: 'person.changed',
						description: 'A nickname, character or look changed',
					},
					{ name: 'Person Joined', value: 'person.joined' },
					{ name: 'Person Left', value: 'person.left' },
					{
						name: 'Session Changed',
						value: 'nextSession.changed',
						description: 'The next session or its poll changed',
					},
					{ name: 'Sound Effect Played', value: 'sound.played' },
					{ name: 'Spotlight Changed', value: 'spotlight.changed' },
					{ name: 'Table Closed', value: 'table.closed', description: 'The last person left' },
					{ name: 'Table Opened', value: 'table.opened', description: 'The first person sat down' },
					{ name: 'Tracker Changed', value: 'trackers.changed' },
					{ name: 'Turn Changed', value: 'initiative.changed' },
				],
			},
		],
	};

	methods = { listSearch: { searchTables } };

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const saved = this.getWorkflowStaticData('node');
				if (!saved.hookId) return false;
				const { hooks } = (await rpgMeetRequest.call(this, 'GET', hooksPath(this))) as {
					hooks: Array<{ id: string; off: boolean }>;
				};
				// One that RPG Meet turned off after failed deliveries is made anew.
				const hook = hooks.find((h) => h.id === saved.hookId);
				if (hook?.off) await rpgMeetRequest.call(this, 'DELETE', `${hooksPath(this)}/${hook.id}`);
				return hook !== undefined && !hook.off;
			},
			async create(this: IHookFunctions): Promise<boolean> {
				const hook = (await rpgMeetRequest.call(this, 'POST', hooksPath(this), {
					url: this.getNodeWebhookUrl('default') as string,
					events: this.getNodeParameter('events') as string[],
				})) as { id: string; secret: string };
				Object.assign(this.getWorkflowStaticData('node'), { hookId: hook.id, secret: hook.secret });
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				const saved = this.getWorkflowStaticData('node');
				if (saved.hookId) {
					try {
						await rpgMeetRequest.call(
							this,
							'DELETE',
							`${hooksPath(this)}/${saved.hookId as string}`,
						);
					} catch (error) {
						// Already gone is as good as removed; anything else is reported.
						if ((error as { httpCode?: string }).httpCode !== '404') return false;
					}
				}
				delete saved.hookId;
				delete saved.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const request = this.getRequestObject();
		const { secret } = this.getWorkflowStaticData('node') as { secret?: string };
		if (!secret || !isSigned(secret, request.rawBody, request.headers['x-rpgmeet-signature'])) {
			this.getResponseObject().status(401).send('Wrong signature').end();
			return { noWebhookResponse: true };
		}
		return { workflowData: [this.helpers.returnJsonArray(this.getBodyData() as IDataObject)] };
	}
}
