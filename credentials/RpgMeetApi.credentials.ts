import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class RpgMeetApi implements ICredentialType {
	name = 'rpgMeetApi';

	displayName = 'RPG Meet API';

	icon: Icon = { light: 'file:../icons/rpgmeet.svg', dark: 'file:../icons/rpgmeet.dark.svg' };

	documentationUrl = 'https://github.com/marcomow/n8n-nodes-rpgmeet#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Token',
			name: 'token',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			placeholder: 'rpgm_...',
			description:
				'In RPG Meet, open your account and go to "API and assistants". Choose "Control" to change things at your tables.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'hidden',
			default: 'https://rpgmeet.app/api/v1',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { Authorization: '=Bearer {{$credentials.token}}' } },
	};

	test: ICredentialTestRequest = {
		request: { baseURL: '={{$credentials.baseUrl}}', url: '/me' },
	};
}
